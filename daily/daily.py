#!/usr/bin/env python3
"""
Daily GTA 6 Shorts engine for @gta6cams.

Stages:
  scan      Find fresh, high-velocity GTA 6 source videos + validated clipper Shorts.
  prep      Download audio/subs for a source and rank the loudest/most reactive moments.
  render    Build 1080x1920@60 clips from a plan.json (Foltyn-style split screen when layout known).
  upload    Upload ready clips, hard cap 5 per IST day, ledger + QA gate.
  auto      Fallback: pick the best prepared moments and render+upload without a human plan.
  status    Show today's ledger and ready clips.

No pip deps. Reuses auto_clipper.py detection/render code and youtube_uploader.py.
"""
import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BASE)
import auto_clipper as ac  # noqa: E402
import youtube_uploader as yu  # noqa: E402
import ytdlp_client as ytc  # noqa: E402

IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
DAILY_DIR = os.path.join(BASE, "daily")
WORK_DIR = os.path.join(BASE, "work", "daily")
LEDGER = os.path.join(WORK_DIR, "ledger.json")
ROSTER = os.path.join(DAILY_DIR, "roster.json")
DAILY_MAX = 5

# Phone defaults, overridable for headless runners.
# CLIP_TMPDIR: scratch dir for section downloads / ass files.
# CLIP_OUTDIR: where finished mp4s are copied for the phone gallery. Empty = skip.
TMP_BASE = os.environ.get("CLIP_TMPDIR") or (
    "/sdcard/Download/tmp" if os.path.isdir("/sdcard/Download/tmp") else None
)
DELIVERY_DIR = os.environ.get("CLIP_OUTDIR", "/sdcard/Download/gta6cams")

DEFAULT_TAGS = [
    "gta 6", "gta 6 shorts", "gta 6 funny moments", "gta 6 clips",
    "gta 6 gameplay", "gta vi", "grand theft auto 6", "gaming shorts",
    "gta 6 reaction", "viral gaming clips",
]

# Slots (IST) used when uploading a batch. YouTube publishAt needs UTC.
SLOTS_IST = ["18:30", "20:00", "21:00", "22:00", "23:00"]


def today_ist():
    return datetime.datetime.now(IST).strftime("%Y-%m-%d")


def day_dir(day=None):
    d = os.path.join(WORK_DIR, day or today_ist())
    os.makedirs(d, exist_ok=True)
    return d


def run(cmd, check=True, timeout=None):
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=timeout)
    if check and p.returncode != 0:
        raise RuntimeError(f"Command failed: {' '.join(cmd[:6])}...\n{p.stderr[-1500:]}")
    return p


def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)


def yt_meta(url, timeout=45):
    """Single-video metadata. Returns {} on failure (never raises)."""
    try:
        p = run(ytc.command(["-J", "--no-warnings", "--no-playlist", url], retries=1),
                check=False, timeout=timeout)
    except subprocess.TimeoutExpired:
        print(f"yt-dlp timeout {timeout}s: {url}", file=sys.stderr)
        return {}
    if p.returncode != 0 or not p.stdout.strip():
        return {}
    try:
        return json.loads(p.stdout)
    except ValueError:
        return {}


def _iso_secs(iso):
    import re as _re
    m = _re.match(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", iso or "")
    if not m:
        return 0
    d, h, mi, se = [int(x or 0) for x in m.groups()]
    return d * 86400 + h * 3600 + mi * 60 + se


def api_items(ids):
    """Batch metadata via YouTube Data API v3 (50 ids per call, 1 quota unit).
    Returns yt-dlp-shaped dicts. Falls back to [] on any error."""
    ids = [i for i in dict.fromkeys(ids) if i][:50]
    if not ids:
        return []
    try:
        token = yu.get_access_token()
    except Exception as e:
        print(f"api auth fail: {e}", file=sys.stderr)
        return []
    q = urllib.parse.urlencode({
        "part": "snippet,statistics,contentDetails",
        "id": ",".join(ids),
        "maxResults": "50",
    })
    req = urllib.request.Request(
        "https://www.googleapis.com/youtube/v3/videos?" + q,
        headers={"Authorization": f"Bearer {token}"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            data = json.loads(r.read().decode("utf-8"))
    except Exception as e:
        print(f"api fail: {e}", file=sys.stderr)
        return []
    out = []
    for it in data.get("items") or []:
        sn = it.get("snippet") or {}
        st = it.get("statistics") or {}
        cd = it.get("contentDetails") or {}
        ts = None
        pub = sn.get("publishedAt")
        if pub:
            try:
                ts = datetime.datetime.fromisoformat(pub.replace("Z", "+00:00")).timestamp()
            except ValueError:
                ts = None
        out.append({
            "id": it.get("id"),
            "title": sn.get("title"),
            "channel": sn.get("channelTitle"),
            "duration": _iso_secs(cd.get("duration")),
            "view_count": int(st.get("viewCount") or 0),
            "timestamp": ts,
        })
    return out


def fmt_secs(sec):
    sec = int(sec or 0)
    return f"{sec // 60}:{sec % 60:02d}"


def yt_flat(url, limit=None):
    cmd = ytc.command(["--flat-playlist", "-J", "--no-warnings"], retries=1)
    if limit:
        cmd += ["--playlist-end", str(limit)]
    cmd.append(url)
    p = run(cmd, check=False, timeout=60)
    if p.returncode != 0 or not p.stdout.strip():
        return []
    try:
        return (json.loads(p.stdout).get("entries") or [])
    except ValueError:
        return []


def is_gta(title):
    t = (title or "").lower()
    return any(k in t for k in ("gta 6", "gta6", "gta vi", "gta vi", "grand theft auto 6", "grand theft auto vi"))


def age_hours(meta):
    ts = meta.get("timestamp") or meta.get("release_timestamp")
    if ts:
        return max(0.5, (datetime.datetime.now(datetime.timezone.utc).timestamp() - ts) / 3600.0)
    up = meta.get("upload_date")
    if up:
        try:
            dt = datetime.datetime.strptime(up, "%Y%m%d").replace(tzinfo=datetime.timezone.utc)
            return max(0.5, (datetime.datetime.now(datetime.timezone.utc) - dt).total_seconds() / 3600.0)
        except ValueError:
            pass
    return 999.0


def tier1_streamer(channel, title):
    """Allowlist + query-driven check. Unknown channels are rejected unless in roster."""
    roster = load_json(ROSTER, {"streamers": []})
    names = [s["match"].lower() for s in roster.get("streamers", [])]
    blob = f"{channel} {title}".lower()
    return next((n for n in names if n in blob), None)


def score_video(meta, streamer=None):
    views = int(meta.get("view_count") or 0)
    dur = float(meta.get("duration") or 0)
    hrs = age_hours(meta)
    if views < 20000 or dur < 480 or hrs > 96:
        return 0.0
    vph = views / hrs
    # recency boost: <24h strong, <48h moderate
    boost = 1.5 if hrs <= 24 else (1.2 if hrs <= 48 else 1.0)
    long_boost = 1.15 if dur >= 1800 else 1.0
    return round(vph * boost * long_boost, 1)


def cmd_scan(args):
    day = day_dir(args.date)
    roster = load_json(ROSTER, {"streamers": []})
    seen = {}
    log = []

    def add(meta, streamer=None):
        vid = meta.get("id")
        if not vid or vid in seen:
            return
        if not is_gta(meta.get("title")):
            return
        ch = meta.get("channel") or meta.get("uploader") or ""
        s = streamer or tier1_streamer(ch, meta.get("title"))
        if not s:
            return
        sc = score_video(meta, s)
        if sc <= 0:
            return
        seen[vid] = {
            "video_id": vid,
            "url": f"https://www.youtube.com/watch?v={vid}",
            "streamer": s,
            "channel": ch,
            "title": meta.get("title"),
            "duration_sec": int(meta.get("duration") or 0),
            "views": int(meta.get("view_count") or 0),
            "age_hours": round(age_hours(meta), 1),
            "views_per_hour": sc,
            "layout": next((x.get("layout", "generic") for x in roster["streamers"] if x["match"].lower() in s), "generic"),
        }

    # 1) Roster channels: latest uploads (flat pass -> one batched API call)
    roster_ids = {}
    for s in roster.get("streamers", []):
        for e in yt_flat(s["channel_url"], limit=6):
            vid = e.get("id")
            if not vid or not is_gta(e.get("title")):
                continue
            roster_ids.setdefault(vid, s["match"])
    got = set()
    for m in api_items(list(roster_ids)):
        got.add(m.get("id"))
        add(m, roster_ids.get(m.get("id")))
    for vid in [v for v in roster_ids if v not in got][:2]:
        m = yt_meta(f"https://www.youtube.com/watch?v={vid}")
        if m:
            add(m, roster_ids.get(vid))

    # 2) Discovery searches: catches streamers not in roster yet.
    for q in args.queries:
        url = f"https://www.youtube.com/results?search_query={q.replace(' ', '+')}&sp=CAMSAhAB"
        ids = []
        for e in yt_flat(url):
            vid = e.get("id")
            if not vid or vid in seen:
                continue
            if not is_gta(e.get("title")):
                continue
            dur = float(e.get("duration") or 0)
            views = int(e.get("view_count") or 0)
            if dur < 480 or views < 50000:
                continue
            ids.append(vid)
        got = set()
        for m in api_items(ids):
            got.add(m.get("id"))
            add(m)
        for vid in [v for v in ids if v not in got][:1]:
            m = yt_meta(f"https://www.youtube.com/watch?v={vid}")
            if m:
                add(m)
        log.append(f"search: {q} -> {len(seen)} candidates so far")

    cands = sorted(seen.values(), key=lambda x: x["views_per_hour"], reverse=True)
    save_json(os.path.join(day, "candidates.json"), cands)

    # 3) Trend check: Shorts from other clippers that exploded this week.
    shorts = []
    for q in ("gta 6 shorts", "gta 6 clip", "gta 6 reaction"):
        url = f"https://www.youtube.com/results?search_query={q.replace(' ', '+')}&sp=CAMSAhAB"
        for e in yt_flat(url):
            dur = float(e.get("duration") or 999)
            views = int(e.get("view_count") or 0)
            if dur <= 90 and views >= 100000:
                shorts.append({
                    "video_id": e.get("id"),
                    "url": f"https://www.youtube.com/shorts/{e.get('id')}",
                    "title": e.get("title"),
                    "channel": e.get("channel"),
                    "views": views,
                    "duration": int(dur),
                })
    dedup = {x["video_id"]: x for x in shorts if x["video_id"]}
    tops = sorted(dedup.values(), key=lambda x: x["views"], reverse=True)[:25]
    save_json(os.path.join(day, "trending_shorts.json"), tops)

    md = [f"# Daily candidates — {args.date or today_ist()}", ""]
    for i, c in enumerate(cands[:15], 1):
        md.append(f"{i}. **{c['streamer']}** — {c['views']:,} views / {c['age_hours']}h = {c['views_per_hour']:,.0f} v/h")
        md.append(f"   - {c['title']} ({c['duration_sec']}s) {c['url']}")
    md += ["", "## Trending Shorts (validation)", ""]
    for t in tops[:12]:
        md.append(f"- {t['views']:,} — {t['channel']}: {t['title']} {t['url']}")
    with open(os.path.join(day, "candidates.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(md))

    print(f"scan: {len(cands)} source candidates, {len(tops)} trending shorts -> {day}")
    for c in cands[:8]:
        print(f"  {c['views_per_hour']:>10,.0f} v/h | {c['streamer'][:18]:18} | {c['duration_sec']}s | {c['title'][:60]}")
    return cands


def vid_from_url(url):
    m = re.search(r"(?:v=|youtu\.be/|shorts/|embed/)([A-Za-z0-9_-]{11})", url or "")
    return m.group(1) if m else None


def meta_for_url(url):
    """API first (fast, no bot-check), yt-dlp fallback."""
    vid = vid_from_url(url)
    if vid:
        items = api_items([vid])
        if items:
            return items[0]
    return yt_meta(url)


def cmd_prep(args):
    day = day_dir(args.date)
    meta = meta_for_url(args.url)
    if not meta:
        raise SystemExit(f"prep: cannot fetch metadata for {args.url}")
    dur_raw = float(meta.get("duration") or 0)
    if dur_raw > 14400:
        raise SystemExit(f"prep: source is {dur_raw/3600:.1f}h — cap is 4h (phone RAM/disk). Pick a shorter VOD.")
    if dur_raw and dur_raw < 480:
        raise SystemExit(f"prep: source is only {dur_raw:.0f}s — need a long VOD, not a clip.")
    vid = meta["id"]
    sdir = os.path.join(day, "sources", vid)
    os.makedirs(sdir, exist_ok=True)
    save_json(os.path.join(sdir, "source.json"), {
        "video_id": vid, "url": args.url, "streamer": args.streamer,
        "title": meta.get("title"), "duration": meta.get("duration"),
        "views": meta.get("view_count"), "channel": meta.get("channel"),
        "layout": args.layout,
    })
    audio, json3 = ac.fetch_audio_and_subs(args.url, sdir)
    moments, pcm = ac.find_top_moments(
        audio, json3, sdir, count=args.count,
        clip_dur=float(args.duration),
    )
    data = []
    for i, (score, start, peak, txt) in enumerate(moments, 1):
        data.append({
            "idx": i, "score": round(score, 1), "start": round(start, 2),
            "peak": round(peak, 2), "text": txt.strip()[:500],
        })
    save_json(os.path.join(sdir, "moments.json"), {
        "video_id": vid, "url": args.url, "streamer": args.streamer,
        "layout": args.layout, "title": meta.get("title"),
        "duration_sec": int(meta.get("duration") or 0),
        "clip_duration": float(args.duration), "moments": data,
        "has_subs": bool(json3),
    })
    print(f"prep: {vid} -> {len(data)} moments ({'subs' if json3 else 'NO SUBS'})")
    for m in data:
        print(f"  {m['idx']}. t={m['start']:7.1f}s score={m['score']:5.1f} | {m['text'][:90]}")
    return vid


def _layout_cfg(streamer, layout="generic"):
    """Build auto_clipper channel_cfg with optional known facecam geometry."""
    roster = load_json(ROSTER, {"streamers": []})
    for s in roster.get("streamers", []):
        if s.get("match") == streamer:
            cfg = {"name": s.get("name", streamer), "credits": s.get("credits", ""),
                   "hashtags": s.get("hashtags", ""), "tags": s.get("tags", DEFAULT_TAGS)}
            if layout == "split" and s.get("facecam"):
                cfg["facecam"] = s["facecam"]
            else:
                cfg["fit"] = True
            return cfg
    return {"name": streamer or "GTA 6", "credits": "", "tags": DEFAULT_TAGS, "fit": True}


def _ffprobe(path):
    p = run(["ffprobe", "-v", "error", "-show_entries",
             "format=duration:stream=width,height,r_frame_rate,codec_type",
             "-of", "json", path], check=False)
    try:
        return json.loads(p.stdout)
    except ValueError:
        return {}


def qa_clip(path):
    info = _ffprobe(path)
    problems = []
    streams = info.get("streams") or []
    v = next((s for s in streams if s.get("codec_type") == "video"), None)
    a = next((s for s in streams if s.get("codec_type") == "audio"), None)
    dur = float((info.get("format") or {}).get("duration") or 0)
    if not v:
        problems.append("no video")
    else:
        if int(v.get("width", 0)) != 1080 or int(v.get("height", 0)) != 1920:
            problems.append(f"dims {v.get('width')}x{v.get('height')}")
        if v.get("r_frame_rate") not in ("60/1", "60000/1001"):
            problems.append(f"fps {v.get('r_frame_rate')}")
    if not a:
        problems.append("no audio")
    if not (8 <= dur <= 59.5):
        problems.append(f"duration {dur:.1f}s")
    return problems, dur


def measure_loudness(path):
    """Return (integrated LUFS, true peak dBTP) measured with ffmpeg ebur128."""
    cmd = ["ffmpeg", "-hide_banner", "-nostats", "-i", path,
           "-af", "ebur128=peak=true", "-f", "null", "-"]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=420)
    out = r.stderr or ""
    tail = out[out.rfind("Summary:"):] if "Summary:" in out else out
    m = re.search(r"I:\s+(-?\d+(?:\.\d+)?) LUFS", tail)
    lufs = float(m.group(1)) if m else None
    m = re.search(r"True peak:\s*\n\s*Peak:\s+(-?\d+(?:\.\d+)?) dBFS", tail)
    tp = float(m.group(1)) if m else None
    return lufs, tp


def fix_true_peak(path, target=-1.0, ceiling=-1.5):
    """Limiter-only pass so true peak lands under `target` without moving loudness."""
    lufs, tp = measure_loudness(path)
    if tp is None or tp <= target:
        return {"fixed": False, "lufs": lufs, "tp": tp}
    limit = 10 ** (ceiling / 20.0)
    tmp = path + ".tp.mp4"
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", path, "-c:v", "copy",
           "-af", f"alimiter=limit={limit:.4f}:level=0:attack=5:release=50",
           "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
           "-movflags", "+faststart", tmp]
    subprocess.run(cmd, check=True, capture_output=True, timeout=420)
    os.replace(tmp, path)
    lufs2, tp2 = measure_loudness(path)
    return {"fixed": True, "lufs": lufs2, "tp": tp2, "tp_before": tp, "lufs_before": lufs}


def cmd_render(args):
    day = day_dir(args.date)
    plan_path = args.plan or os.path.join(day, "plan.json")
    plan = load_json(plan_path, None)
    if not plan:
        raise SystemExit(f"render: missing {plan_path}")
    clips = plan.get("clips") or []
    cfg = {
        "hook_duration_sec": float(plan.get("hook_duration_sec", 1.6)),
        "clip_duration_sec": float(plan.get("clip_duration_sec", 18.0)),
        "output_fps": int(plan.get("fps", 60)),
        "video_format": plan.get("video_format", "308+251"),
        "export_dir": os.path.join(day, "ready"),
        "auto_upload_youtube": False,
    }
    made = []
    skipped = 0
    for i, item in enumerate(clips, 1):
        if args.only and i != args.only:
            continue
        vid = item["video_id"]
        existing = os.path.join(day, "ready", f"{vid}_{i:02d}", f"{vid}_clip_{i:02d}.mp4")
        if not args.force and os.path.exists(existing):
            info = _ffprobe(existing)
            streams = info.get("streams") or []
            v = next((x for x in streams if x.get("codec_type") == "video"), None)
            dur = float((info.get("format") or {}).get("duration") or 0)
            if (v and int(v.get("width", 0)) == 1080 and int(v.get("height", 0)) == 1920
                    and dur >= cfg["clip_duration_sec"] - 0.5):
                print(f"  skip {i}/{len(clips)}: {existing} already good ({dur:.1f}s)", flush=True)
                skipped += 1
                continue
        sdir = os.path.join(day, "sources", vid)
        moments_doc = load_json(os.path.join(sdir, "moments.json"), None)
        if not moments_doc:
            print(f"  skip {vid}: no moments.json (run prep)")
            continue
        m = next((x for x in moments_doc["moments"] if int(x["idx"]) == int(item["idx"])), None)
        if not m:
            print(f"  skip {vid} idx {item['idx']}")
            continue
        print(f"  render {i}/{len(clips)}: {item.get('streamer')} {vid} idx={item['idx']} t={m['start']}s", flush=True)
        moment = (float(m["score"]), float(m["start"]), float(m["peak"]), m.get("text", ""))
        ch_cfg = _layout_cfg(item.get("streamer"), item.get("layout"))
        # Title/hook override through a thin monkeypatch keeps auto_clipper untouched.
        orig_label = ac.make_label_from_text
        if item.get("title") and item.get("hook"):
            ac.make_label_from_text = lambda txt, idx, _t=item["title"], _h=item["hook"]: (_t, _h)
        try:
            out_mp4, label = ac.render_moment(
                item["source_url"], vid, i, moment, ch_cfg, cfg,
                os.path.join(sdir, "audio.en-orig.json3") if os.path.exists(os.path.join(sdir, "audio.en-orig.json3")) else os.path.join(sdir, "audio.en.json3"),
                os.path.join(sdir, "audio_16k.pcm"),
                sdir, os.path.join(day, "ready", f"{vid}_{i:02d}"),
            )
        finally:
            ac.make_label_from_text = orig_label
        problems, dur = qa_clip(out_mp4)
        if problems and not args.allow_bad_qa:
            print(f"  QA FAIL {out_mp4}: {problems}")
            continue
        meta = {
            "clip_id": f"{vid}_i{int(item['idx']):03d}",
            "file": out_mp4,
            "streamer": item.get("streamer"),
            "source_url": item["source_url"],
            "source_title": moments_doc.get("title"),
            "title": item.get("title") or label,
            "hook": item.get("hook") or "",
            "description": item.get("description") or "",
            "tags": item.get("tags") or DEFAULT_TAGS,
            "duration": round(dur, 2),
            "qa": "pass" if not problems else problems,
            "created": datetime.datetime.now(IST).isoformat(timespec="seconds"),
            "uploaded": None,
        }
        pack = os.path.dirname(out_mp4)
        save_json(os.path.join(pack, "meta.json"), meta)
        try:
            dest_dir = DELIVERY_DIR
            if not dest_dir:
                raise RuntimeError("delivery disabled (CLIP_OUTDIR empty)")
            os.makedirs(dest_dir, exist_ok=True)
            dst = os.path.join(dest_dir, os.path.basename(out_mp4))
            shutil.copy2(out_mp4, dst)
            meta["delivered_to"] = dst
            save_json(os.path.join(pack, "meta.json"), meta)
            print(f"  delivered {dst}")
        except Exception as exc:  # noqa: BLE001 - delivery must never kill a render
            print(f"  deliver note: {exc}")
        made.append(meta)
        print(f"  OK {out_mp4} ({dur:.1f}s)")
    print(f"render: {len(made)} clips ready")
    if getattr(args, "only", None) and not made and not skipped:
        raise SystemExit(f"render: clip {args.only} not made")
    return made


def load_ledger():
    return load_json(LEDGER, {"uploads": []})


def uploads_on(day_str, ledger=None):
    ledger = ledger or load_ledger()
    return [u for u in ledger["uploads"] if u.get("date_ist") == day_str and u.get("video_id")]


def cmd_upload(args):
    day = day_dir(args.date)
    ledger = load_ledger()
    day_str = today_ist()
    used = len(uploads_on(day_str, ledger))
    if used >= args.max:
        print(f"upload: daily cap hit ({used}/{args.max}) — nothing uploaded")
        return []
    slots = args.slots or SLOTS_IST
    ready_root = os.path.join(day, "ready")
    # hard guard: never upload the same clip twice (re-renders reuse clip_id)
    done_clips = {(u.get("clip_id") or "") for u in ledger["uploads"] if u.get("video_id")}
    packs = []
    for name in sorted(os.listdir(ready_root)) if os.path.isdir(ready_root) else []:
        meta_path = os.path.join(ready_root, name, "meta.json")
        meta = load_json(meta_path, None)
        if not meta or meta.get("uploaded"):
            continue
        if meta.get("clip_id") in done_clips:
            meta["duplicate_of"] = next(
                (u["video_id"] for u in ledger["uploads"] if u.get("clip_id") == meta.get("clip_id")), None)
            save_json(meta_path, meta)
            print(f"  SKIP duplicate clip_id {meta.get('clip_id')} -> {meta['duplicate_of']}")
            continue
        packs.append(meta)
    packs.sort(key=lambda m: m.get("created", ""))
    todo = packs[: max(0, args.max - used)]
    if not todo:
        print("upload: no unuploaded ready clips")
        return []

    out = []
    for i, meta in enumerate(todo):
        if not os.path.exists(meta["file"]):
            print(f"  missing file: {meta['file']}")
            continue
        lv = fix_true_peak(meta["file"])
        if lv.get("fixed"):
            print(f"  TP fixed {meta['clip_id']}: {lv['tp_before']:+.1f} -> {lv['tp']:+.1f} dBTP, {lv['lufs']:.1f} LUFS")
        meta["loudness"] = {"lufs": lv.get("lufs"), "true_peak": lv.get("tp")}
        save_json(os.path.join(os.path.dirname(meta["file"]), "meta.json"), meta)
        desc = meta.get("description") or (
            f"Credit: @{meta.get('streamer', 'streamer')}\n\n"
            f"{meta.get('hook', '')}\n\nWhat would you do here? 👇\n\n"
            "#gta6 #gta6shorts #gta6clips #gaming #shorts"
        )
        try:
            if args.schedule and i < len(slots):
                hh, mm = map(int, slots[i].split(":"))
                now = datetime.datetime.now(IST)
                pub = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
                if pub <= now + datetime.timedelta(minutes=15):
                    pub += datetime.timedelta(days=1)
                pub_utc = pub.astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                res = yu.upload_video(meta["file"], meta["title"], desc,
                                      privacy="private", tags=meta.get("tags"), publish_at=pub_utc)
                live = pub.strftime("%Y-%m-%d %H:%M IST")
            else:
                res = yu.upload_video(meta["file"], meta["title"], desc,
                                      privacy=args.privacy, tags=meta.get("tags"))
                live = "public now"
        except Exception as exc:  # noqa: BLE001 - report and keep batch alive
            body = getattr(exc, "read", lambda: b"")()
            text = body.decode("utf-8", "ignore")[:300] if body else str(exc)[:300]
            print(f"  UPLOAD FAIL {meta['clip_id']}: {text}")
            if "quotaExceeded" in text or "uploadLimitExceeded" in text:
                break
            continue
        vid = res.get("id")
        url = f"https://youtube.com/shorts/{vid}"
        meta["uploaded"] = {"video_id": vid, "url": url, "at": live,
                            "date_ist": day_str, "privacy": args.privacy if not args.schedule else "scheduled"}
        save_json(os.path.join(os.path.dirname(meta["file"]), "meta.json"), meta)
        ledger["uploads"].append({
            "date_ist": day_str, "video_id": vid, "url": url, "clip_id": meta["clip_id"],
            "streamer": meta.get("streamer"), "title": meta.get("title"),
            "uploaded_at": datetime.datetime.now(IST).isoformat(timespec="seconds"),
            "scheduled_for": live,
        })
        save_json(LEDGER, ledger)
        out.append(meta)
        print(f"  uploaded {meta['clip_id']} -> {url} ({live})")
    print(f"upload: {len(out)} this run; {len(uploads_on(day_str, ledger))} today")
    return out


def cmd_auto(args):
    """Fully automated daily fallback: scan -> prep best sources -> render 5 -> upload."""
    day = day_dir(args.date)
    src_root = os.path.join(day, "sources")
    uploads = load_ledger().get("uploads", [])
    # Stable per-moment identity since 2026-12-14: {vid}_i{idx:03d}.
    # Legacy ids ({vid}_{pos}) cannot be mapped back to a moment, so those
    # sources stay fully retired: never risk re-uploading a published moment.
    strict_vids, used_moments = set(), {}
    for u in uploads:
        cid = u.get("clip_id") or ""
        hit = re.match(r"^(.+)_i(\d{3})$", cid)
        if hit:
            used_moments.setdefault(hit.group(1), set()).add(int(hit.group(2)))
        elif u.get("video_id"):
            strict_vids.add(u["video_id"])

    prepared = [v for v in (os.listdir(src_root) if os.path.isdir(src_root) else [])
                if os.path.exists(os.path.join(src_root, v, "moments.json"))]

    if not prepared or getattr(args, "rescan", False):
        # 1) discovery
        scan_ns = argparse.Namespace(date=args.date, queries=getattr(args, "queries", None) or [
            "gta 6 stream", "gta 6 live", "gta 6 funny moments", "gta 6 rage", "gta 6 police chase",
            "gta 6 roleplay", "gta 6 heist", "gta 6 gameplay", "gta 6 update", "gta 6 trolling"])
        cands = cmd_scan(scan_ns) or []
        cands = [c for c in cands if c["video_id"] not in strict_vids]
        # streamer-diverse pick: at most one source per streamer
        picked, seen_streamers = [], set()
        for c in cands:
            key = c["streamer"].lower()
            if key in seen_streamers:
                continue
            seen_streamers.add(key)
            picked.append(c)
            if len(picked) >= args.max:
                break
        # backfill if not enough streamers
        for c in cands:
            if len(picked) >= args.max:
                break
            if c not in picked:
                picked.append(c)
        # 2) prep each
        for c in picked:
            try:
                cmd_prep(argparse.Namespace(
                    url=c["url"], streamer=c["streamer"], layout=c.get("layout", "fit"),
                    count=6, duration=args.duration, date=args.date))
            except (SystemExit, Exception) as exc:  # noqa: BLE001
                print(f"  auto: prep failed {c['video_id']}: {exc}")
                continue

    src_root = os.path.join(day, "sources")
    plan = {"clips": [], "clip_duration_sec": args.duration, "fps": 60}
    per_source = {}

    # 3) pick best moment per source, then fill round-robin up to max
    docs = []
    for vid in os.listdir(src_root) if os.path.isdir(src_root) else []:
        doc = load_json(os.path.join(src_root, vid, "moments.json"), None)
        if doc and doc.get("moments") and doc.get("video_id") not in strict_vids:
            docs.append(doc)
    docs.sort(key=lambda d: max(m["score"] for m in d["moments"]), reverse=True)

    # 5 clips: try up to 2 per source across top sources for variety
    for round_no in (0, 1):
        for doc in docs:
            done_idx = used_moments.get(doc["video_id"], set())
            ranked = [m for m in sorted(doc["moments"], key=lambda x: x["score"], reverse=True)
                      if int(m["idx"]) not in done_idx]
            if len(ranked) <= round_no:
                continue
            m = ranked[round_no]
            used_idx = per_source.setdefault(doc["video_id"], [])
            if m["idx"] in used_idx:
                continue
            used_idx.append(m["idx"])
            plan["clips"].append({
                "video_id": doc["video_id"], "source_url": doc["url"],
                "streamer": doc.get("streamer"), "layout": doc.get("layout", "fit"),
                "idx": m["idx"],
            })
            if len(plan["clips"]) >= args.max:
                break
        if len(plan["clips"]) >= args.max:
            break

    if not plan["clips"]:
        print("auto: nothing usable")
        return []
    save_json(os.path.join(day, "plan_auto.json"), plan)
    made = cmd_render(argparse.Namespace(date=args.date, plan=os.path.join(day, "plan_auto.json"),
                                        allow_bad_qa=False, only=None, force=False))
    if getattr(args, "no_upload", False):
        print(f"auto: {len(made)} clips ready (upload skipped)")
        return made
    return cmd_upload(argparse.Namespace(date=args.date, max=min(args.max, len(made)),
                                         privacy=args.privacy, schedule=args.schedule,
                                         slots=None))


def cmd_status(args):
    led = load_ledger()
    day_str = today_ist()
    today = uploads_on(day_str, led)
    print(f"date: {day_str} | uploads today: {len(today)}/{DAILY_MAX}")
    for u in today:
        print(f"  {u['uploaded_at'][11:16]} {u['clip_id']} {u['url']} ({u.get('scheduled_for')})")
    ready = os.path.join(day_dir(day_str), "ready")
    n = 0
    for name in os.listdir(ready) if os.path.isdir(ready) else []:
        m = load_json(os.path.join(ready, name, "meta.json"), None)
        if m and not m.get("uploaded"):
            n += 1
    print(f"unuploaded ready clips: {n}")


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("scan")
    s.add_argument("--date")
    s.add_argument("--queries", nargs="*", default=[
        "gta 6 stream", "gta 6 live", "gta 6 funny moments", "gta 6 rage", "gta 6 police chase",
        "gta 6 roleplay", "gta 6 heist", "gta 6 gameplay", "gta 6 update", "gta 6 trolling",
    ])
    s.set_defaults(func=cmd_scan)

    p = sub.add_parser("prep")
    p.add_argument("--url", required=True)
    p.add_argument("--streamer", required=True)
    p.add_argument("--layout", default="generic")
    p.add_argument("--count", type=int, default=6)
    p.add_argument("--duration", type=float, default=18.0)
    p.add_argument("--date")
    p.set_defaults(func=cmd_prep)

    r = sub.add_parser("render")
    r.add_argument("--plan")
    r.add_argument("--date")
    r.add_argument("--allow-bad-qa", action="store_true")
    r.add_argument("--only", type=int, help="render only this clip number (1-based)")
    r.add_argument("--force", action="store_true", help="re-render even if output exists")
    r.set_defaults(func=cmd_render)

    u = sub.add_parser("upload")
    u.add_argument("--date")
    u.add_argument("--max", type=int, default=DAILY_MAX)
    u.add_argument("--privacy", default="public", choices=["public", "unlisted", "private"])
    u.add_argument("--schedule", action="store_true")
    u.add_argument("--slots", nargs="*")
    u.set_defaults(func=cmd_upload)

    a = sub.add_parser("auto")
    a.add_argument("--date")
    a.add_argument("--max", type=int, default=DAILY_MAX)
    a.add_argument("--duration", type=float, default=18.0)
    a.add_argument("--privacy", default="public")
    a.add_argument("--schedule", action="store_true")
    a.add_argument("--no-upload", action="store_true", help="render only, skip upload")
    a.add_argument("--rescan", action="store_true", help="ignore prepared sources and scan fresh")
    a.add_argument("--queries", nargs="*")
    a.set_defaults(func=cmd_auto)

    st = sub.add_parser("status")
    st.set_defaults(func=cmd_status)

    args = ap.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
