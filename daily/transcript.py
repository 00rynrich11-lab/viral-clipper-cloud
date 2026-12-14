#!/usr/bin/env python3
"""Fetch YouTube captions via youtube-transcript-api (works when timedtext 429s)
and convert the rolling auto-caption cues into a json3 file that auto_clipper's
write_ass() can read.

Rolling cues repeat the previous line, so cues are de-duplicated word by word.

Usage: python3 daily/transcript.py <video_id_or_url> <out.json3>
"""
import json
import re
import sys


def vid_of(s):
    m = re.search(r"(?:v=|youtu\.be/|shorts/|embed/)([A-Za-z0-9_-]{11})", s)
    return m.group(1) if m else s.strip()


def dereoll(cues):
    """Return [(start, word)] with rolling duplicates removed."""
    words = []
    for cue in cues:
        start = float(cue.get("start") or 0)
        dur = float(cue.get("duration") or 0)
        text = (cue.get("text") or "").replace("\n", " ").strip()
        tokens = [t for t in re.split(r"\s+", text) if t]
        if not tokens:
            continue
        # how many leading tokens of this cue already exist at the tail of words
        overlap = 0
        max_k = min(len(tokens), len(words), 12)
        for k in range(max_k, 0, -1):
            if [w.upper() for _, w in words[-k:]] == [t.upper() for t in tokens[:k]]:
                overlap = k
                break
        new = tokens[overlap:]
        if not new:
            continue
        # distribute the cue duration across the new words
        step = dur / max(1, len(tokens))
        off = overlap * step
        for i, t in enumerate(new):
            words.append((round(start + off + i * step, 3), t))
    return words


def build_json3(words, video_id=""):
    events = []
    for i, (start, word) in enumerate(words):
        end = words[i + 1][0] if i + 1 < len(words) else start + 0.4
        dur = max(0.12, min(0.85, round(end - start, 3)))
        events.append({
            "tStartMs": int(start * 1000),
            "dDurationMs": int(dur * 1000),
            "segs": [{"utf8": " " + word, "tOffsetMs": 0}],
        })
    return {"events": events, "video_id": video_id}


def fetch(video_id):
    from youtube_transcript_api import YouTubeTranscriptApi
    api = YouTubeTranscriptApi()
    tr = api.fetch(video_id, languages=["en"])
    return tr.to_raw_data()


def write_for(video_id, out_path):
    cues = fetch(video_id)
    doc = build_json3(dereoll(cues), video_id)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False)
    return len(doc["events"])


if __name__ == "__main__":
    vid = vid_of(sys.argv[1])
    out = sys.argv[2]
    n = write_for(vid, out)
    print(f"wrote {n} words -> {out}")
