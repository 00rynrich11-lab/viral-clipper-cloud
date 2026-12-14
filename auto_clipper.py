#!/usr/bin/env python3
"""
Automated Daily YouTube Viral Clipper
- Checks channels in channels.json for new videos
- Detects top shocking/laughing/screaming/emotional 15-20s moments
- Builds 1080x1920 reference-style 50/50 split-screen clips with 1.6s hook,
  Anton bold center label, word-by-word captions, and SFX
- Optionally syncs output to an rclone Google Drive remote for Zapier auto-upload
"""
import argparse
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import time

import ytdlp_client as ytc

BASE = os.path.dirname(os.path.abspath(__file__))
CONFIG_PATH = os.path.join(BASE, "channels.json")
STATE_PATH = os.path.join(BASE, "work/processed.json")
FONT_DIR = os.path.join(BASE, "assets")
SFX_DIR = os.path.join(BASE, "assets/sfx")

EMO_WORDS = {
    "what", "no", "bro", "god", "omg", "crazy", "insane", "wait", "stop",
    "rich", "poor", "million", "billion", "police", "cop", "cops", "gun",
    "shoot", "shot", "dead", "die", "died", "jail", "arrested", "laugh",
    "crying", "cry", "scream", "holy", "wtf", "dude", "actually", "really",
    "why", "scam", "robbed", "stolen", "broke", "fire", "exploded", "cheating",
}


def run(cmd, check=True):
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if check and p.returncode != 0:
        raise RuntimeError(f"Command failed: {' '.join(cmd)}\n{p.stderr[-1200:]}")
    return p


def load_state():
    if os.path.exists(STATE_PATH):
        return json.load(open(STATE_PATH, encoding="utf-8"))
    return {"processed_ids": []}


def save_state(state):
    os.makedirs(os.path.dirname(STATE_PATH), exist_ok=True)
    with open(STATE_PATH, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2)


def get_latest_videos(channel_url, limit=3):
    p = run(ytc.command([
        "--flat-playlist", "--dump-single-json",
        "--playlist-end", str(limit), channel_url,
    ]))
    data = json.loads(p.stdout)
    entries = data.get("entries") or []
    videos = []
    for e in entries:
        vid = e.get("id")
        if vid:
            videos.append({
                "id": vid,
                "title": e.get("title") or vid,
                "url": f"https://www.youtube.com/watch?v={vid}",
            })
    return videos


AUDIO_EXTS = ("webm", "m4a", "opus", "mka", "ogg", "mp3", "aac")


def audio_file(work_dir):
    """Whatever container yt-dlp actually wrote for the audio (251=webm, 140=m4a...)."""
    try:
        names = sorted(os.listdir(work_dir))
    except OSError:
        return None
    for name in names:
        stem, _, ext = name.partition(".")
        if stem != "audio" or ext not in AUDIO_EXTS:
            continue
        path = os.path.join(work_dir, name)
        if os.path.getsize(path) > 1000:
            return path
    return None


def fetch_audio_and_subs(video_url, work_dir):
    """Audio is mandatory, subtitles are best-effort (YouTube 429s subtitles often).

    Every player-client group (ytdlp_client.attempts) is tried in order and the
    first one that yields a real audio file is remembered for the rest of the run.
    A datacenter IP that YouTube bot-walls needs this loop: one hardcoded client
    kills the whole pipeline.
    """
    os.makedirs(work_dir, exist_ok=True)
    audio_path = audio_file(work_dir)
    if not audio_path:
        extra = ["-f", "251/140/ba", "-o", os.path.join(work_dir, "audio.%(ext)s"), video_url]
        errors = []
        for spec in ytc.attempts():
            p = subprocess.run(ytc.command(extra, spec=spec, retries=2),
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            audio_path = audio_file(work_dir)
            print(f"  audio {ytc.label(spec)} -> "
                  f"{'ok ' + os.path.basename(audio_path) if audio_path else 'failed'}", flush=True)
            if audio_path:
                ytc.remember(spec)
                break
            errors.append(f"[{ytc.label(spec)}] {(p.stderr or '').strip()[-600:]}")
        if not audio_path:
            raise RuntimeError("audio download failed on every client:\n" + "\n".join(errors))

    json3 = None
    for cand in ("audio.en-orig.json3", "audio.en.json3"):
        p = os.path.join(work_dir, cand)
        if os.path.exists(p):
            json3 = p
            break
    if not json3:
        sub = ytc.command(["--skip-download",
                           "--write-auto-subs", "--sub-langs", "en.*,en", "--sub-format", "json3",
                           "-o", os.path.join(work_dir, "audio.%(ext)s"), video_url])
        p = subprocess.run(sub, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        for cand in ("audio.en-orig.json3", "audio.en.json3"):
            ap = os.path.join(work_dir, cand)
            if os.path.exists(ap):
                json3 = ap
                break
        if not json3:
            # yt-dlp timedtext 429s often; youtube-transcript-api still works.
            try:
                sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "daily"))
                import transcript as _tr
                vid = _tr.vid_of(video_url)
                target = os.path.join(work_dir, "audio.en.json3")
                n = _tr.write_for(vid, target)
                if n:
                    json3 = target
                    print(f"subs via transcript api: {n} words", flush=True)
            except Exception as exc:  # noqa: BLE001
                print(f"warn: no subtitles ({exc}) — captions will be missing", flush=True)
    return audio_path, json3


def find_top_moments(audio_path, json3_path, work_dir, count=5, clip_dur=17.0):
    pcm_path = os.path.join(work_dir, "audio_16k.pcm")
    if not os.path.exists(pcm_path):
        run(["ffmpeg", "-y", "-i", audio_path, "-ac", "1", "-ar", "16000", "-f", "s16le", pcm_path, "-loglevel", "error"])

    # Stream the PCM in 0.5s windows so long VODs never blow up RAM (phone has ~1GB free).
    step = 8000 * 2  # 0.5s window, 16k mono s16le
    rms_list = []
    with open(pcm_path, "rb") as f:
        idx = 0
        while True:
            chunk = f.read(step)
            if len(chunk) < step:
                break
            samples = struct.unpack(f"<{len(chunk) // 2}h", chunk)
            rms = math.sqrt(sum(s * s for s in samples) / float(len(samples)))
            db = 20.0 * math.log10(max(rms, 1.0) / 32768.0)
            rms_list.append((idx * 0.5, db))
            idx += 1

    lines = []
    if json3_path and os.path.exists(json3_path):
        j = json.load(open(json3_path, encoding="utf-8"))
        for ev in j.get("events", []):
            segs = ev.get("segs") or []
            t0 = ev.get("tStartMs", 0) / 1000.0
            txt = "".join(s.get("utf8", "") for s in segs).replace("\n", " ").strip()
            if txt:
                lines.append((t0, txt))

    win_steps = int(clip_dur * 2)
    candidates = []
    for idx in range(6, max(7, len(rms_list) - win_steps)):
        t = rms_list[idx][0]
        win_dbs = [rms_list[k][1] for k in range(idx, idx + win_steps)]
        prev_dbs = [rms_list[k][1] for k in range(max(0, idx - 6), idx)]
        max_db = max(win_dbs)
        peak_offset = win_dbs.index(max_db) * 0.5
        jump = max_db - (sum(prev_dbs) / len(prev_dbs))
        loud_cnt = sum(1 for d in win_dbs if d > -15.0)
        txt = " ".join(tx for ts, tx in lines if t <= ts <= t + clip_dur)
        low_txt = txt.lower()
        emo_hits = len(set(re.findall(r"[a-z']+", low_txt)) & EMO_WORDS)
        tag_bonus = 3.5 if any(tag in low_txt for tag in ("[scream", "[laughter", "[gasps", "[cry")) else 0.0
        score = (max_db + 30.0) * 1.4 + jump * 1.1 + loud_cnt * 0.9 + emo_hits * 1.6 + tag_bonus
        candidates.append((score, t, t + peak_offset, txt))

    candidates.sort(reverse=True)
    picked = []
    for c in candidates:
        if all(abs(c[1] - p[1]) >= 35.0 for p in picked):
            picked.append(c)
        if len(picked) >= count:
            break
    picked.sort(key=lambda x: x[1])
    return picked, pcm_path


def make_label_from_text(txt, idx):
    clean = re.sub(r"\[[^\]]+\]", "", txt).strip()
    words = [w for w in re.findall(r"[A-Za-z0-9$']+", clean) if len(w) > 1]
    if not words:
        return f"*VIRAL MOMENT #{idx}*", "WAIT FOR THIS REACTION!!"
    # Prefer exciting short phrase
    snippet = " ".join(words[:4]).upper()
    return f"*{snippet}?!*", f"WAIT FOR THIS... {snippet}!!"


STOP_WORDS = {
    "the", "and", "that", "this", "with", "for", "you", "are", "was", "have",
    "just", "like", "what", "when", "they", "from", "your", "here", "there",
    "going", "gonna", "want", "know", "think", "right", "really", "actually",
}

KEYWORD_THEMES = [
    ({"cop", "cops", "police", "arrested", "jail", "stars"}, "Crazy Cop Chase", "🚓🚨"),
    ({"car", "truck", "drive", "driver", "driving", "tire", "crash"}, "Insane Car Stunt", "🚗💥"),
    ({"plane", "jet", "fly", "flying", "mars", "sky"}, "Wild Jet Flight", "✈️😱"),
    ({"gator", "alligator", "tiger", "snake", "shark", "bear"}, "Wild Animal Attack", "🐊😨"),
    ({"money", "rich", "poor", "million", "billion", "robbed", "scam"}, "Insane Money Moment", "💸🤯"),
    ({"gun", "shoot", "shot", "dead", "die", "died", "exploded", "fire"}, "Total Chaos Moment", "💥🔥"),
    ({"laugh", "crying", "cry", "funny", "lmao"}, "Funniest Reaction Ever", "😂💀"),
    ({"secret", "weird", "crazy", "insane", "wtf", "omg", "holy"}, "Unbelievable Game Moment", "🤯👀"),
]

FALLBACK_EMOJIS = ["😱🔥", "😂💀", "🚨🤯", "💥👀", "🚗💨", "🎮⚡", "😭🔥", "🤯✨", "💀🎯", "🔥😎"]


def make_short_title(txt, idx, channel_cfg, used_phrases=None):
    """Build a unique 2-3 word clip-aware Short title keeping prefix & hashtags."""
    if channel_cfg.get("title"):
        return channel_cfg["title"]
    prefix = channel_cfg.get("title_prefix", "@FoltynFamily").strip()
    suffix = channel_cfg.get("title_hashtags", "#gta6#viral#shorts").strip()

    low = re.sub(r"\[[^\]]+\]", "", txt).lower()
    toks = re.findall(r"[a-z0-9']+", low)
    tok_set = set(toks)

    phrase, emoji = None, None
    for keys, theme_phrase, theme_emoji in KEYWORD_THEMES:
        if (tok_set & keys) and (used_phrases is None or theme_phrase not in used_phrases):
            phrase, emoji = theme_phrase, theme_emoji
            break

    if not phrase:
        keywords = [w for w in toks if w not in STOP_WORDS and len(w) > 2]
        dedup_kw = []
        for w in keywords:
            if w not in dedup_kw:
                dedup_kw.append(w)
        picked = dedup_kw[:3] if len(dedup_kw) >= 2 else ["Insane", "Gaming", f"Clip{idx}"]
        phrase = " ".join(w.capitalize() for w in picked[:3])
        if used_phrases is not None and phrase in used_phrases:
            phrase = f"{phrase} #{idx}"
        emoji = FALLBACK_EMOJIS[(idx - 1) % len(FALLBACK_EMOJIS)]
    else:
        if idx > 1 and (idx % 2 == 0):
            emoji = emoji[0] + FALLBACK_EMOJIS[(idx - 1) % len(FALLBACK_EMOJIS)][0]

    if used_phrases is not None:
        used_phrases.add(phrase)
    title = f"{prefix} {phrase} {emoji} {suffix}"
    return title[:100]


def align_t0(src_webm, approx_start, ref_pcm_path, work_dir):
    wav_clip = os.path.join(work_dir, "tmp_clip_8k.pcm")
    run(["ffmpeg", "-y", "-i", src_webm, "-vn", "-ac", "1", "-ar", "8000", "-t", "11", "-f", "s16le", wav_clip, "-loglevel", "error"])
    a_raw = open(wav_clip, "rb").read()
    a = struct.unpack("<" + "h" * (len(a_raw) // 2), a_raw)

    win_start = max(0.0, approx_start - 15.0)
    with open(ref_pcm_path, "rb") as f:
        f.seek(int(win_start * 16000) * 2)
        b_raw = f.read(int(34.0 * 16000) * 2)
    b = struct.unpack("<" + "h" * (len(b_raw) // 2), b_raw)[::2]

    start_idx = min(24000, max(0, len(a) - 32000))
    seg = a[start_idx : start_idx + 24000]
    best_err, best_off = 1e18, 0
    for off in range(0, max(1, len(b) - len(seg)), 40):
        err = sum(abs(seg[i] - b[off + i]) for i in range(0, len(seg), 12))
        if err < best_err:
            best_err, best_off = err, off
    return win_start + (best_off - start_idx) / 8000.0


def fmt_ass_time(sec):
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = sec % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def extract_words(json3_path, start_s, end_s):
    if not json3_path or not os.path.exists(json3_path):
        return []
    j = json.load(open(json3_path, encoding="utf-8"))
    words = []
    for ev in j.get("events", []):
        t_ev = ev.get("tStartMs", 0) / 1000.0
        dur_ev = ev.get("dDurationMs", 0) / 1000.0
        segs = ev.get("segs") or []
        for idx, seg in enumerate(segs):
            txt = re.sub(r"\[[^\]]+\]", "", seg.get("utf8", "").replace("\n", " ")).strip()
            if not txt:
                continue
            off = seg.get("tOffsetMs", 0) / 1000.0
            w_start = t_ev + off
            w_end = t_ev + (segs[idx + 1].get("tOffsetMs", int(dur_ev * 1000)) / 1000.0 if idx + 1 < len(segs) else max(dur_ev, 0.35))
            w_end = max(w_start + 0.12, min(w_end, w_start + 0.85))
            if w_end >= start_s and w_start <= end_s:
                for sub in txt.split():
                    words.append([max(w_start, start_s), min(w_end, end_s), sub.upper()])
    for i in range(len(words) - 1):
        if words[i][1] > words[i + 1][0]:
            words[i][1] = words[i + 1][0]
        if words[i][1] <= words[i][0]:
            words[i][1] = words[i][0] + 0.12
    return words


def _ass_t(sec):
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    return f"{h}:{m:02d}:{sec % 60:05.2f}"


def _clean_word(t):
    t = re.sub(r"\[[^\]]*\]", "", t or "")
    t = t.replace(">>", " ").replace("\n", " ")
    t = re.sub(r"[^A-Za-z0-9'’!?$%&+\-]", "", t)
    return t.strip().upper()


STOP = set("""A AN THE AND BUT OR SO TO OF IN ON AT IT IS ARE WAS WERE BE BEEN AM
I ME MY WE US YOU YOUR HE SHE THEY THEM THIS THAT THESE THOSE WHAT WHY HOW WHO WHEN
WHERE DO DOES DID CAN COULD WOULD SHOULD WILL JUST NOT NO YEAH YEP OK OKAY LIKE FOR
WITH AS FROM UP DOWN OUT ABOUT ALL GOT GET GOING GO WENT HAS HAVE HAD HE'S SHE'S
THEY'RE WE'RE YOU'RE IT'S THAT'S I'M DON'T DIDN'T CAN'T WON'T THERE HERE THEN THAN
UM UH OH AH YALL""".split())


def _phrases(words, max_words=6, max_gap=0.85):
    out, cur = [], []
    for w in words:
        if cur and (len(cur) >= max_words or (w[0] - cur[-1][1]) > max_gap):
            out.append(cur); cur = []
        cur.append(w)
        if w[2].endswith(("?", "!")) and len(cur) >= 2:
            out.append(cur); cur = []
    if cur:
        out.append(cur)
    return out


def _bgr(rgb):
    r, g, b = rgb[0:2], rgb[2:4], rgb[4:6]
    return f"&H00{b}{g}{r}&"


# reference palette: fill, brighter same-hue for the colour pulse
KEY_COLORS = [
    "&H0000FFFF",  # Pure Yellow
    "&H000000FF",  # Pure Red
    "&H00FFCC00",  # Vivid Blue
    "&H00FF00FF",  # Hot Pink
    "&H0000FF00",  # Neon Green
    "&H0000A5FF",  # Bright Orange
]


def _core(t):
    return t.strip("!?.,:;'\"")


def _pick_key(ph):
    if len(ph) <= 2:
        return 0, len(ph) - 1
    idxs = [i for i, w in enumerate(ph) if _core(w[2]) not in STOP and len(_core(w[2])) >= 3]
    if not idxs:
        idxs = [max(range(len(ph)), key=lambda i: len(ph[i][2]))]
    best = max(idxs, key=lambda i: (len(_core(ph[i][2])), i))
    a = b = best
    if (b + 1 < len(ph) and _core(ph[b + 1][2]) not in STOP
            and len(_core(ph[b][2])) + len(_core(ph[b + 1][2])) <= 11):
        b += 1
    return a, b


def _key_events(t0, t1, text, y, size, color, hot):
    """Three stacked events = black edge + white ring + coloured fill."""
    s, e = _ass_t(t0), _ass_t(t1)
    anim = (r"\fscx42\fscy42\frz-5"
            r"\t(0,110,\fscx116\fscy116\frz2)"
            r"\t(110,230,\fscx100\fscy100\frz0)"
            r"\fax0.07")
    base = f"\\an5\\pos(540,{y})\\fs{size}{anim}"
    return [
        f"Dialogue: 1,{s},{e},KeyEdge,,0,0,0,,{{{base}}}{text}",
        f"Dialogue: 2,{s},{e},KeyBlob,,0,0,0,,{{{base}}}{text}",
        "Dialogue: 3,%s,%s,KeyFill,,0,0,0,,{%s\\c%s\\t(0,320,\\1c%s)}%s" % (s, e, base, hot, color, text),
    ]







def write_ass(json3_path, title, hook_text, hook_dur, main_start, main_dur, out_ass):
    """EXACT matching reference: TRIPLE-LAYER (Glow + Edge + Fill), SNAP pop, white-to-color pulse."""
    total_dur = hook_dur + main_dur
    words = extract_words(json3_path, main_start, main_start + main_dur)
    words = [(st, en, _clean_word(tx)) for st, en, tx in words]
    words = [w for w in words if w[2]]

    header = """[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: KeyFill,Poppins ExtraBold,130,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,1,0,1,0,0,5,10,10,10,1
Style: KeyEdge,Poppins ExtraBold,130,&H00000000,&H00000000,&H00000000,&H00000000,-1,0,0,0,100,100,1,0,1,4,0,5,10,10,10,1
Style: KeyGlow,Poppins ExtraBold,130,&H00FFFFFF,&H00FFFFFF,&H00FFFFFF,&H00000000,-1,0,0,0,100,100,1,0,1,12,0,5,10,10,10,1
Style: Ctx,Poppins ExtraBold,52,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,1,0,1,4,3,5,10,10,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    events = []

    def fit(size, text, max_w=920):
        est = max(1, len(text)) * 0.60 * size
        return size if est <= max_w else int(max(40, size * max_w / est))

    def wrap2(text, size, max_w):
        """Split into at most 2 balanced lines so the font stays big instead of shrinking."""
        if len(text) * 0.60 * size <= max_w:
            return [text]
        words = text.split()
        if len(words) < 2:
            return [text]
        best = None
        for i in range(1, len(words)):
            l1, l2 = " ".join(words[:i]), " ".join(words[i:])
            worst = max(len(l1), len(l2))
            if best is None or worst < best[0]:
                best = (worst, [l1, l2])
        return best[1]

    def get_pop_events(text, start, end, y, color, size, rotation=0):
        s_ts, e_ts = _ass_t(start), _ass_t(end)
        # 1. Snap Animation: Scale 30% -> 125% -> 100% in 180ms
        anim = (r"\fscx30\fscy30\frz%d\t(0,90,\fscx122\fscy122\frz%d)\t(90,190,\fscx100\fscy100\frz%d)"
                % (rotation - 5, rotation + 2, rotation))
        # 2. White-to-Color Pulse: Start pure white, transition to theme color
        pulse = r"\c&H00FFFFFF&\t(40,240,\c%s&)" % color
        fade = r"\fad(60,100)"
        base_tags = r"\an5\pos(540,%d)\fs%d%s%s" % (y, size, anim, fade)
        
        return [
            # Layer 1: Extreme outer glow (colored)
            "Dialogue: 1,%s,%s,KeyGlow,,0,0,0,,{%s\\c%s\\blur16}%s" % (s_ts, e_ts, base_tags, color, text),
            # Layer 2: Hard black edge for readability
            "Dialogue: 2,%s,%s,KeyEdge,,0,0,0,,{%s}%s" % (s_ts, e_ts, base_tags, text),
            # Layer 3: Main fill with pulse
            "Dialogue: 3,%s,%s,KeyFill,,0,0,0,,{%s%s}%s" % (s_ts, e_ts, base_tags, pulse, text),
        ]

    # 1. Hook
    hook = (hook_text or "").strip().upper()
    if hook:
        lines = wrap2(hook, 145, 980)
        h_size = fit(145, max(lines, key=len), 980)
        if len(lines) == 1:
            events.extend(get_pop_events(lines[0], 0, hook_dur, 960, "&H0000FFFF", h_size))
        else:
            line_h = int(h_size * 1.02)
            y0 = 960 - line_h // 2
            for li, ln in enumerate(lines):
                events.extend(get_pop_events(ln, 0, hook_dur, y0 + li * line_h, "&H0000FFFF", h_size))

    # 2. Body - reference-matched two-tier captions from daily/caption_engine.py
    import os as _os
    import sys as _sys
    _sys.path.insert(0, _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "daily"))
    import caption_engine as CE
    cw = CE.load_words(json3_path, main_start, main_start + main_dur)
    shift = hook_dur - main_start
    for x in cw:
        x["s"] += shift
        x["e"] += shift
    groups = CE.build_groups(cw, total_dur)
    events.extend(CE.ass_events(groups))

    with open(out_ass, "w", encoding="utf-8") as f:
        f.write(header + "\n".join(events) + "\n")
def render_moment(video_url, vid, idx, moment, channel_cfg, cfg, json3_path, ref_pcm_path, work_dir, out_dir):
    _, main_start, peak_t, txt = moment
    hook_dur = cfg["hook_duration_sec"]
    main_dur = cfg["clip_duration_sec"]
    hook_start = max(main_start, min(peak_t - 0.6, main_start + main_dur - hook_dur))
    fps = int(cfg.get("output_fps", 30))

    dl_start = max(0.0, main_start - 4.0)
    dl_end = main_start + main_dur + 2.5
    src_webm = os.path.join(work_dir, f"src_{vid}_{idx:02d}.webm")
    if os.path.exists(src_webm) and os.path.getsize(src_webm) < 400_000:
        os.remove(src_webm)  # stale partial from a killed run
    if not os.path.exists(src_webm):
        fmt = cfg.get("video_format", "308+251") + "/303+251/299+140/bestvideo[height<=1080]+bestaudio/best"
        extra = [
            "--no-part", "--remote-components", "ejs:github",
            "--sleep-requests", "1",
            "-f", fmt,
            "--download-sections", f"*{dl_start:.1f}-{dl_end:.1f}",
            "-o", src_webm, video_url,
        ]
        errors = []
        for spec in ytc.attempts():
            p = subprocess.run(ytc.command(extra, spec=spec, retries=3),
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            got = os.path.exists(src_webm) and os.path.getsize(src_webm) > 400_000
            print(f"  section {ytc.label(spec)} -> {'ok' if got else 'failed'}", flush=True)
            if got:
                ytc.remember(spec)
                break
            if os.path.exists(src_webm):
                os.remove(src_webm)  # never let a partial poison the next client
            errors.append(f"[{ytc.label(spec)}] {(p.stderr or '').strip()[-600:]}")
        if not (os.path.exists(src_webm) and os.path.getsize(src_webm) > 400_000):
            raise RuntimeError(
                f"Failed downloading section for {vid} clip {idx} on every client:\n"
                + "\n".join(errors))

    t0_global = align_t0(src_webm, dl_start, ref_pcm_path, work_dir)
    hs = max(0.0, hook_start - t0_global)
    ms = max(0.0, main_start - t0_global)

    title, hook_text = make_label_from_text(txt, idx)
    ass_path = os.path.join(work_dir, f"cap_{vid}_{idx:02d}.ass")
    write_ass(json3_path, title, hook_text, hook_dur, main_start, main_dur, ass_path)

    fc_cfg = channel_cfg.get("facecam")
    fit_cfg = channel_cfg.get("fit")
    if fc_cfg:
        # roster geometry is calibrated on a 2560x1440 source: scale it down so a
        # crop can never exceed the downloaded frame (1080p sources broke ffmpeg).
        try:
            pr = run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                      "-show_entries", "stream=width,height", "-of", "csv=p=0", src_webm])
            iw, ih = [int(x) for x in pr.stdout.strip().split(",")[:2]]
        except Exception:
            iw, ih = 0, 0
        if iw and ih:
            fx, fy, fw, fh = fc_cfg["x"], fc_cfg["y"], fc_cfg["w"], fc_cfg["h"]
            gx, gy, gw, gh = (fc_cfg["gameplay_x"], fc_cfg["gameplay_y"],
                              fc_cfg["gameplay_w"], fc_cfg["gameplay_h"])
            k = min(1.0, iw / max(fx + fw, gx + gw), ih / max(fy + fh, gy + gh))
            if k < 1.0:
                fc_cfg = dict(fc_cfg)
                for key in ("x", "y", "w", "h", "gameplay_x", "gameplay_y",
                            "gameplay_w", "gameplay_h"):
                    fc_cfg[key] = max(2, int(fc_cfg[key] * k) // 2 * 2)
                print(f"  geometry scaled x{k:.3f} for {iw}x{ih}")
    hook_mp4 = os.path.join(work_dir, f"hook_{vid}_{idx:02d}.mp4")
    main_mp4 = os.path.join(work_dir, f"main_{vid}_{idx:02d}.mp4")

    if fit_cfg:
        # Full 16:9 frame preserved (facecam + gameplay), blurred fill behind,
        # captions live in the empty lower third. Works for any streamer layout.
        fit_y = int(channel_cfg.get("fit_y", 250))
        fit_fc = (
            f"[0:v]split=2[bg][fg];"
            f"[bg]scale=270:480:force_original_aspect_ratio=increase:flags=fast_bilinear,"
            f"crop=270:480,gblur=sigma=10,scale=1080:1920:flags=bilinear,eq=brightness=-0.18:saturation=1.05[bgv];"
            f"[fg]scale=1080:-2:flags=lanczos,cas=0.45,setsar=1[fgv];"
            f"[bgv][fgv]overlay=0:{fit_y}:shortest=1,setsar=1,fps={fps},setpts=PTS-STARTPTS"
        )
        h_fc = fit_fc + "[hv];[0:a]aresample=48000,asetpts=PTS-STARTPTS[ha]"
        m_fc = fit_fc + "[mv];[0:a]aresample=48000,asetpts=PTS-STARTPTS[ma]"
    elif fc_cfg:
        fx, fy, fw, fh = fc_cfg["x"], fc_cfg["y"], fc_cfg["w"], fc_cfg["h"]
        gx, gy, gw, gh = fc_cfg["gameplay_x"], fc_cfg["gameplay_y"], fc_cfg["gameplay_w"], fc_cfg["gameplay_h"]
        top_h = int(fc_cfg.get("top_h", 960))
        bot_h = 1920 - top_h
        h_fc = (
            f"[0:v]split=2[hf][hg];"
            f"[hf]crop={int(fw*0.89)}:{int(fh*0.89)}:{int(fx+fw*0.055)}:{int(fy+fh*0.055)},scale=1080:{top_h}:flags=bicubic,setsar=1,eq=contrast=1.08:saturation=1.16[hfo];"
            f"[hg]crop={int(gw*0.90)}:{int(gh*0.90)}:{int(gx+gw*0.05)}:{int(gy+gh*0.05)},scale=1080:{bot_h}:flags=bicubic,setsar=1,eq=contrast=1.06:saturation=1.12[hgo];"
            f"[hfo][hgo]vstack=inputs=2,fps={fps},setpts=PTS-STARTPTS[hv];[0:a]aresample=48000,asetpts=PTS-STARTPTS[ha]"
        )
        m_fc = (
            f"[0:v]split=2[mf][mg];"
            f"[mf]crop={fw}:{fh}:{fx}:{fy},scale=1080:{top_h}:flags=bicubic,setsar=1,eq=contrast=1.06:saturation=1.14[mfo];"
            f"[mg]crop={gw}:{gh}:{gx}:{gy},scale=1080:{bot_h}:flags=bicubic,setsar=1,eq=contrast=1.05:saturation=1.10[mgo];"
            f"[mfo][mgo]vstack=inputs=2,fps={fps},setpts=PTS-STARTPTS[mv];[0:a]aresample=48000,asetpts=PTS-STARTPTS[ma]"
        )
    else:
        # Generic blurred-background 9:16 + sharp center crop fallback
        h_fc = f"[0:v]scale=1080:1920:force_original_aspect_ratio=increase:flags=bicubic,crop=1080:1920,setsar=1,fps={fps},setpts=PTS-STARTPTS[hv];[0:a]aresample=48000,asetpts=PTS-STARTPTS[ha]"
        m_fc = h_fc.replace("[hv]", "[mv]").replace("[ha]", "[ma]")

    for ss, dur, fc_str, out_tmp, v_lbl, a_lbl in (
        (hs, hook_dur, h_fc, hook_mp4, "[hv]", "[ha]"),
        (ms, main_dur, m_fc, main_mp4, "[mv]", "[ma]"),
    ):
        if os.path.exists(out_tmp):
            os.remove(out_tmp)
        run([
            "ffmpeg", "-y", "-threads", "1", "-ss", f"{ss:.3f}", "-t", f"{dur:.3f}", "-i", src_webm,
            "-filter_complex", fc_str, "-map", v_lbl, "-map", a_lbl,
            "-c:v", "libx264", "-preset", "ultrafast", "-crf", "17",
            "-x264-params", "rc-lookahead=1:sync-lookahead=0:threads=1",
            "-pix_fmt", "yuv420p", "-r", str(fps), "-c:a", "pcm_s16le", "-ar", "48000", out_tmp,
        ])

    sfx_events = [(0.0, "boom.wav", 0.9), (max(0.1, hook_dur - 0.2), "whoosh.wav", 0.7), (max(1.8, hook_dur + (peak_t - main_start)), "boom.wav", 0.85)]
    sfx_inputs, sfx_filters, amix_labels = [], [], ["[main_a]"]
    for i_sfx, (delay_s, sfx_file, vol) in enumerate(sfx_events, start=2):
        sfx_inputs.extend(["-i", os.path.join(SFX_DIR, sfx_file)])
        ms_d = int(round(delay_s * 1000))
        sfx_filters.append(f"[{i_sfx}:a]aresample=48000,volume={vol},adelay={ms_d}|{ms_d}[sfx{i_sfx}]")
        amix_labels.append(f"[sfx{i_sfx}]")

    final_fc = (
        f"[0:v][1:v]concat=n=2:v=1:a=0,ass='{ass_path}':fontsdir='{FONT_DIR}'[vout];"
        f"[0:a][1:a]concat=n=2:v=0:a=1,loudnorm=I=-14:TP=-1.0:LRA=11[main_a];"
        f"{';'.join(sfx_filters)};{''.join(amix_labels)}amix=inputs={len(amix_labels)}:duration=first:normalize=0,alimiter=limit=0.84[aout]"
    )
    os.makedirs(out_dir, exist_ok=True)
    out_mp4 = os.path.join(out_dir, f"{vid}_clip_{idx:02d}.mp4")
    run([
        "ffmpeg", "-y", "-threads", "2", "-i", hook_mp4, "-threads", "2", "-i", main_mp4, *sfx_inputs,
        "-filter_complex", final_fc, "-map", "[vout]", "-map", "[aout]",
        "-c:v", "libx264", "-preset", "superfast", "-crf", "18",
        "-x264-params", "rc-lookahead=4:sync-lookahead=0:threads=2",
        "-pix_fmt", "yuv420p", "-r", str(fps), "-c:a", "aac", "-b:a", "256k", "-ar", "48000",
        "-movflags", "+faststart", out_mp4,
    ])
    for tmp in (src_webm, hook_mp4, main_mp4):
        if os.path.exists(tmp):
            os.remove(tmp)
    return out_mp4, title


def process_video(video, channel_cfg, cfg, dry_run=False):
    vid = video["id"]
    work_dir = os.path.join(BASE, f"work/{vid}")
    audio_path, json3_path = fetch_audio_and_subs(video["url"], work_dir)
    moments, pcm_path = find_top_moments(
        audio_path, json3_path, work_dir,
        count=int(cfg.get("clips_per_video", 5)),
        clip_dur=float(cfg.get("clip_duration_sec", 17.0)),
    )
    used_phrases = set()
    if dry_run:
        print(f"[DRY-RUN] {vid} ({video['title']}): found {len(moments)} moments")
        for i, m in enumerate(moments, 1):
            t_lbl, _ = make_label_from_text(m[3], i)
            s_title = make_short_title(m[3], i, channel_cfg, used_phrases)
            print(f"  {i}. t={m[1]:.1f}s peak={m[2]:.1f}s score={m[0]:.1f} {t_lbl} | title={s_title}")
        return []

    out_dir = os.path.join(cfg["export_dir"], vid)
    results = []
    credits = channel_cfg.get("credits", f"@{channel_cfg.get('name', 'Streamer')}")
    hashtags = channel_cfg.get("hashtags", "#Shorts #Gaming #Viral #FunnyMoments")
    tags = channel_cfg.get("tags", ["gaming shorts", "viral shorts", "funny gaming clips"])
    for i, m in enumerate(moments, 1):
        out_mp4, label = render_moment(video["url"], vid, i, m, channel_cfg, cfg, json3_path, pcm_path, work_dir, out_dir)
        short_title = make_short_title(m[3], i, channel_cfg, used_phrases)
        clean_quote = re.sub(r"\[[^\]]+\]", "", m[3]).strip()[:160]
        desc = (
            f"{credits}\n\n"
            f"Insane reaction from {channel_cfg.get('name', 'the stream')} in \"{video['title']}\": \"{clean_quote}...\" 🤯🔥\n\n"
            f"Comment your reaction below! 👇\n\n{hashtags}"
        )
        results.append({"file": out_mp4, "title": short_title, "description": desc, "tags": tags})

    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2)

    remote = cfg.get("rclone_remote", "").strip()
    if remote and shutil.which("rclone"):
        for item in results:
            run(["rclone", "copy", item["file"], remote])

    if cfg.get("auto_upload_youtube") and os.path.exists(os.path.join(BASE, "work/yt_token.json")):
        import youtube_uploader as yu
        privacy = cfg.get("youtube_privacy", "private")
        for item in results:
            res = yu.upload_video(item["file"], item["title"], item["description"], privacy=privacy, tags=item.get("tags"))
            item["youtube_url"] = f"https://youtube.com/shorts/{res.get('id')}"
        with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
            json.dump(results, f, indent=2)
    return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--video-url", help="Process a single YouTube URL instead of polling channels")
    ap.add_argument("--dry-run", action="store_true", help="Detect moments only without downloading/rendering video")
    ap.add_argument("--limit", type=int, default=1, help="Latest videos per channel to check")
    args = ap.parse_args()

    cfg = json.load(open(CONFIG_PATH, encoding="utf-8"))
    state = load_state()

    if args.video_url:
        m = re.search(r"(?:v=|youtu\.be/)([A-Za-z0-9_-]{11})", args.video_url)
        vid = m.group(1) if m else f"vid_{int(time.time())}"
        process_video({"id": vid, "title": vid, "url": args.video_url}, cfg["channels"][0], cfg, dry_run=args.dry_run)
        return

    for ch in cfg["channels"]:
        vids = get_latest_videos(ch["url"], limit=args.limit)
        for v in vids:
            if v["id"] in state["processed_ids"]:
                continue
            process_video(v, ch, cfg, dry_run=args.dry_run)
            if not args.dry_run:
                state["processed_ids"].append(v["id"])
                save_state(state)


if __name__ == "__main__":
    main()
