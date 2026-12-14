#!/usr/bin/env python3
"""Fast GTA6 candidate scan via YouTube Data API v3 (no yt-dlp, no bot-check).

Usage: python3 daily/api_scan.py [--hours 96] [--min-views 20000] [--json out.json]

For every roster streamer: channels.list(forHandle/for id) -> uploads playlist ->
playlistItems.list -> videos.list (batched) -> filter GTA6 + duration/recency -> score v/h.
"""
import argparse
import datetime
import json
import os
import sys
import urllib.parse
import urllib.request

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BASE)
import youtube_uploader as yu  # noqa: E402

ROSTER = os.path.join(BASE, "daily", "roster.json")
GTA_RE = ("gta 6", "gta6", "gta vi", "grand theft auto 6", "grand theft auto vi")


def api(path, **params):
    token = yu.get_access_token()
    q = urllib.parse.urlencode(params)
    req = urllib.request.Request(
        f"https://www.googleapis.com/youtube/v3/{path}?{q}",
        headers={"Authorization": f"Bearer {token}"},
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def iso_secs(iso):
    import re
    m = re.match(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", iso or "")
    if not m:
        return 0
    d, h, mi, s = [int(x or 0) for x in m.groups()]
    return d * 86400 + h * 3600 + mi * 60 + s


def is_gta(title):
    t = (title or "").lower()
    return any(k in t for k in GTA_RE)


def channel_uploads(handle_or_url, match):
    """Resolve channel -> uploads playlist id."""
    parts = [x for x in handle_or_url.split("?")[0].split("/") if x]
    h = ""
    for x in parts:
        if x.startswith("@"):
            h = x
            break
    if not h:
        for i, x in enumerate(parts):
            if x == "channel" and i + 1 < len(parts):
                h = parts[i + 1]
                break
    if h.startswith("@"):
        d = api("channels", part="contentDetails,snippet", forHandle=h)
    elif h.startswith("UC"):
        d = api("channels", part="contentDetails,snippet", id=h)
    else:
        raise RuntimeError(f"channel parse fail: {handle_or_url}")
    items = d.get("items") or []
    if not items:
        return None, None
    it = items[0]
    return it["contentDetails"]["relatedPlaylists"]["uploads"], it["snippet"]["title"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--hours", type=int, default=96)
    ap.add_argument("--min-views", type=int, default=20000)
    ap.add_argument("--max-age-days", type=int, default=7)
    ap.add_argument("--json", default=os.path.join(BASE, "work", "daily", "api_candidates.json"))
    args = ap.parse_args()

    roster = json.load(open(ROSTER, encoding="utf-8"))
    now = datetime.datetime.now(datetime.timezone.utc)
    ids, match_of = [], {}

    for s in roster.get("streamers", []):
        try:
            up, title = channel_uploads(s["channel_url"], s["match"])
        except Exception as e:
            print(f"!! {s['match']}: channel resolve fail: {e}", file=sys.stderr)
            continue
        if not up:
            print(f"!! {s['match']}: no uploads playlist", file=sys.stderr)
            continue
        try:
            pl = api("playlistItems", part="contentDetails", playlistId=up, maxResults=6)
        except Exception as e:
            print(f"!! {s['match']}: playlist fail: {e}", file=sys.stderr)
            continue
        for it in pl.get("items") or []:
            vid = (it.get("contentDetails") or {}).get("videoId")
            if vid:
                ids.append(vid)
                match_of[vid] = s["match"]

    cands = []
    for i in range(0, len(ids), 50):
        try:
            d = api(
                "videos",
                part="snippet,statistics,contentDetails",
                id=",".join(ids[i : i + 50]),
                maxResults=50,
            )
        except Exception as e:
            print(f"!! videos batch fail: {e}", file=sys.stderr)
            continue
        for v in d.get("items") or []:
            vid = v["id"]
            sn, st, cd = v.get("snippet", {}), v.get("statistics", {}), v.get("contentDetails", {})
            title = sn.get("title") or ""
            if not is_gta(title):
                continue
            dur = iso_secs(cd.get("duration"))
            views = int(st.get("viewCount") or 0)
            try:
                pub = datetime.datetime.fromisoformat(sn["publishedAt"].replace("Z", "+00:00"))
            except Exception:
                continue
            age_h = max(0.5, (now - pub).total_seconds() / 3600)
            if dur < 480 or views < args.min_views or age_h > args.max_age_days * 24:
                continue
            cands.append({
                "video_id": vid,
                "url": f"https://www.youtube.com/watch?v={vid}",
                "streamer": match_of.get(vid, sn.get("channelTitle", "")),
                "channel": sn.get("channelTitle"),
                "title": title,
                "duration_sec": dur,
                "views": views,
                "age_hours": round(age_h, 1),
                "views_per_hour": round(views / age_h, 1),
                "published": sn.get("publishedAt"),
            })

    cands.sort(key=lambda c: c["views_per_hour"], reverse=True)
    os.makedirs(os.path.dirname(args.json), exist_ok=True)
    json.dump(cands, open(args.json, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    print(f"api_scan: {len(ids)} videos checked -> {len(cands)} candidates -> {args.json}")
    for c in cands[:10]:
        print(f"{c['views_per_hour']:>10,.0f} v/h | {c['streamer'][:16]:16} | {c['duration_sec']}s | {c['title'][:60]}")


if __name__ == "__main__":
    main()
