#!/usr/bin/env python3
"""Normalize reel audio to -14 LUFS / true peak <= -1 dBTP without touching video.

- Measures integrated loudness + true peak (ebur128).
- Applies one gain stage; if peaks would exceed the ceiling, a sample limiter
  (limit=0.72) catches them before AAC (AAC adds inter-sample overshoot).
- Re-measures and retries once with corrected gain.

Usage: python3 daily/fix_audio.py <file.mp4> [...]
Rewrites each file in place (video stream copied as-is).
"""
import json
import os
import re
import subprocess
import sys

TARGET_I = -14.0
TP_CEIL = -1.2      # aim below this so AAC overshoot keeps us <= -1.0
LIMIT = 0.72        # sample ceiling when limiting is needed (~-2.9 dBFS)


def sh(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)


def measure(path):
    p = sh(["ffmpeg", "-hide_banner", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"])
    tail = p.stderr.split("Summary:")[-1]
    i = re.search(r"I:\s+(-?\d+\.\d+)\s+LUFS", tail)
    tp = re.search(r"Peak:\s+(-?\d+\.\d+)\s+dBFS", tail)
    return (float(i.group(1)) if i else None, float(tp.group(1)) if tp else None)


def render(src, dst, gain, use_limiter):
    af = f"volume={gain:.2f}dB"
    if use_limiter:
        af += f",alimiter=limit={LIMIT}:level=0"
    af += ",aresample=48000"
    cmd = [
        "ffmpeg", "-y", "-v", "error", "-i", src,
        "-map", "0:v", "-map", "0:a", "-c:v", "copy",
        "-af", af, "-c:a", "aac", "-b:a", "256k", "-ar", "48000",
        "-movflags", "+faststart", dst,
    ]
    p = sh(cmd)
    return p.returncode == 0, p.stderr[-400:]


def process(path):
    i0, tp0 = measure(path)
    if i0 is None:
        print(f"FAIL {path}: cannot measure")
        return False
    gain = TARGET_I - i0
    limiter = False
    tmp = path + ".fix.mp4"
    for attempt in (1, 2, 3):
        limiter = (tp0 + gain) > TP_CEIL
        ok, err = render(path, tmp, gain, limiter)
        if not ok:
            print(f"FAIL {path}: ffmpeg error {err}")
            return False
        i1, tp1 = measure(tmp)
        good = (i1 is not None and abs(i1 - TARGET_I) <= 0.4 and tp1 is not None and tp1 <= -1.0)
        print(f"  {os.path.basename(path)} try{attempt}: {i0}->{i1} LUFS | TP {tp0}->{tp1} | gain {gain:+.2f} limiter={limiter}")
        if good:
            os.replace(tmp, path)
            return True
        # correct gain toward target, keep true-peak headroom
        if i1 is None:
            break
        gain += (TARGET_I - i1)
        tp0 = tp1 if tp1 is not None else tp0
    print(f"FAIL {path}: still out of tolerance")
    if os.path.exists(tmp):
        os.remove(tmp)
    return False


def main(paths):
    ok = 0
    for p in paths:
        if process(p):
            ok += 1
    print(f"fix_audio: {ok}/{len(paths)} fixed")
    return 0 if ok == len(paths) else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
