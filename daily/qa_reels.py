#!/usr/bin/env python3
"""QA gate for reels: dims/fps/audio/duration/loudness/true-peak/dead-air.

Usage: python3 daily/qa_reels.py <dir-or-files...>
Exit 1 if any clip fails.
"""
import json
import os
import re
import subprocess
import sys

TARGET_I = -14.0
TOL = 1.0
MAX_TP = -1.0
MAX_SILENCE = 0.4


def sh(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)


def probe(path):
    p = sh(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", path])
    return json.loads(p.stdout or "{}")


def loudness(path):
    p = sh(["ffmpeg", "-hide_banner", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"])
    err = p.stderr
    summary = err.split("Summary:")[-1] if "Summary:" in err else err
    i = re.search(r"I:\s+(-?\d+\.\d+)\s+LUFS", summary)
    tp = re.search(r"Peak:\s+(-?\d+\.\d+)\s+dBFS", summary)
    return (float(i.group(1)) if i else None, float(tp.group(1)) if tp else None)


def silence_gaps(path):
    p = sh(["ffmpeg", "-hide_banner", "-i", path, "-af",
            f"silencedetect=noise=-40dB:d={MAX_SILENCE}", "-f", "null", "-"])
    return [float(x) for x in re.findall(r"silence_duration:\s+(\d+\.\d+)", p.stderr)]


def check(path):
    probs = []
    info = probe(path)
    streams = info.get("streams") or []
    v = next((s for s in streams if s.get("codec_type") == "video"), None)
    a = next((s for s in streams if s.get("codec_type") == "audio"), None)
    dur = float((info.get("format") or {}).get("duration") or 0)
    if not v:
        probs.append("no video stream")
    else:
        if (int(v.get("width", 0)), int(v.get("height", 0))) != (1080, 1920):
            probs.append(f"dims {v.get('width')}x{v.get('height')}")
        if v.get("r_frame_rate") not in ("60/1", "60000/1001"):
            probs.append(f"fps {v.get('r_frame_rate')}")
        if v.get("codec_name") != "h264":
            probs.append(f"codec {v.get('codec_name')}")
        if v.get("pix_fmt") != "yuv420p":
            probs.append(f"pix_fmt {v.get('pix_fmt')}")
    if not a:
        probs.append("no audio")
    else:
        if int(a.get("sample_rate", 0)) != 48000:
            probs.append(f"sample_rate {a.get('sample_rate')}")
    if not (8 <= dur <= 59.5):
        probs.append(f"duration {dur:.1f}s")
    li, tp = loudness(path)
    if li is None or abs(li - TARGET_I) > TOL:
        probs.append(f"loudness {li} LUFS")
    if tp is None or tp > MAX_TP:
        probs.append(f"true peak {tp} dBFS")
    gaps = [g for g in silence_gaps(path) if g > MAX_SILENCE]
    if gaps:
        probs.append(f"dead air {max(gaps):.2f}s")
    # faststart: moov before mdat
    head = open(path, "rb").read(300000)
    if head.find(b"moov") == -1 or (head.find(b"mdat") != -1 and head.find(b"moov") > head.find(b"mdat")):
        probs.append("not faststart")
    return probs, dur, li, tp


def main(paths):
    files = []
    for p in paths:
        if os.path.isdir(p):
            files += [os.path.join(p, f) for f in sorted(os.listdir(p)) if f.endswith(".mp4")]
        else:
            files.append(p)
    bad = 0
    for f in files:
        probs, dur, li, tp = check(f)
        status = "PASS" if not probs else "FAIL"
        print(f"{status} | {os.path.basename(f)} | {dur:.2f}s | {li} LUFS | TP {tp} | "
              + ("ok" if not probs else "; ".join(probs)))
        bad += bool(probs)
    print(f"\n{len(files) - bad}/{len(files)} pass")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
