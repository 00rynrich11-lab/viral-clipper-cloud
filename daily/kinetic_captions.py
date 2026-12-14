#!/usr/bin/env python3
"""kinetic_captions.py - free, local kinetic captions for any video.

Takes a video + subtitles (SRT or YouTube json3) and burns the reference
caption style (two-tier context/keyword, coloured keyword, heavy outline)
or a kinetic variant (snap pop + micro jitter) straight into the video.
No website, no account, no upload: ffmpeg + libass only.

Usage:
  python3 daily/kinetic_captions.py --video in.mp4 --srt subs.srt --out out.mp4
  python3 daily/kinetic_captions.py --json3 audio.en.json3 --start 108.5 \
      --duration 8 --video in.mp4 --out out.mp4 --preset kinetic --audit
  python3 daily/kinetic_captions.py --srt subs.srt --out cap.ass --ass-only
"""
import argparse
import os
import re
import subprocess
import sys
import tempfile

import caption_engine as ce


# ---------------------------------------------------------------- srt input

def _srt_ts(ts):
    h, m, rest = ts.strip().replace(",", ".").split(":")
    return int(h) * 3600 + int(m) * 60 + float(rest)


def load_srt_words(path, start_s=0.0, end_s=1e9):
    """SRT cues -> word list in the same shape caption_engine builds from json3."""
    words = []
    with open(path, encoding="utf-8-sig") as f:
        blocks = re.split(r"\n\s*\n", f.read().strip())
    for block in blocks:
        lines = [ln for ln in block.splitlines() if ln.strip()]
        if len(lines) < 2 or "-->" not in lines[0] and "-->" not in lines[1]:
            continue
        if "-->" in lines[0]:
            tline, text = lines[0], " ".join(lines[1:])
        else:
            tline, text = lines[1], " ".join(lines[2:])
        m = re.match(r"(\S+)\s*-->\s*(\S+)", tline)
        if not m:
            continue
        c_s, c_e = _srt_ts(m.group(1)), _srt_ts(m.group(2))
        if c_e <= start_s or c_s >= end_s:
            continue
        toks = text.replace("\n", " ").split()
        if not toks:
            continue
        total_chars = sum(len(t) + 1 for t in toks)
        t = c_s
        for tok in toks:
            share = (len(tok) + 1) / total_chars
            w_e = min(c_e, t + (c_e - c_s) * share)
            clean = ce._clean_token(tok)
            if clean:
                words.append({
                    "s": max(t, start_s),
                    "e": min(w_e, end_s),
                    "text": clean,
                    "brk": bool(re.search(r"[.?!]", tok)),
                })
            t = w_e
    return words


# ---------------------------------------------------------------- ass extras

POP_SNAP = r"\fscx86\fscy86\t(0,70,\fscx105\fscy105)\t(70,140,\fscx100\fscy100)"
JITTER = r"\frz-2\t(0,60,\frz2)\t(60,130,\frz0)"


def _inject_tags(ass_text, extra):
    """Add extra tags to every keyword Dialogue tag block."""
    out = []
    for line in ass_text.splitlines():
        if line.startswith("Dialogue:") and "KeyFill" in line or line.startswith("Dialogue:") and "KeyEdge" in line:
            line = re.sub(r"\{([^}]*)\}", lambda m: "{" + m.group(1) + extra + "}", line, count=1)
        out.append(line)
    return "\n".join(out)


# ---------------------------------------------------------------- burn

def burn(video, ass_path, out_path):
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", video, "-vf", f"ass={ass_path}",
        "-c:v", "libx264", "-preset", "medium", "-crf", "18",
        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart", out_path,
    ]
    subprocess.run(cmd, check=True)


def main(argv=None):
    ap = argparse.ArgumentParser(description="free local kinetic captions (SRT/json3 -> ASS/mp4)")
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--srt")
    src.add_argument("--json3")
    ap.add_argument("--video", help="burn into this video")
    ap.add_argument("--start", type=float, default=0.0)
    ap.add_argument("--duration", type=float, default=None)
    ap.add_argument("--out", required=True, help="output mp4 (or .ass with --ass-only)")
    ap.add_argument("--preset", default="reference", choices=["reference", "kinetic"])
    ap.add_argument("--ass-only", action="store_true")
    ap.add_argument("--audit", action="store_true")
    a = ap.parse_args(argv)

    end = a.start + a.duration if a.duration else 1e9
    if a.srt:
        words = load_srt_words(a.srt, a.start, end)
    else:
        end_abs = a.start + a.duration if a.duration else 1e9
        words = ce.load_words(a.json3, a.start, end_abs)
        for w in words:
            w["s"] -= a.start
            w["e"] -= a.start
    clip_dur = a.duration or (max(w["e"] for w in words) + 0.5 if words else 1.0)
    groups = ce.build_groups(words, clip_dur)
    if a.audit:
        print("audit:", ce.audit(groups, words))

    tmp_base = os.environ.get("CLIP_TMPDIR") or (
        "/sdcard/Download/tmp" if os.path.isdir("/sdcard/Download/tmp") else tempfile.gettempdir()
    )
    os.makedirs(tmp_base, exist_ok=True)
    tmp_ass = os.path.join(tmp_base, "kinetic_%d.ass" % os.getpid())
    ce.write_ass(groups, tmp_ass)
    if a.preset == "kinetic":
        txt = open(tmp_ass, encoding="utf-8").read()
        open(tmp_ass, "w", encoding="utf-8").write(_inject_tags(txt, POP_SNAP + JITTER))

    if a.ass_only:
        os.replace(tmp_ass, a.out)
        print("wrote", a.out)
        return
    if not a.video:
        raise SystemExit("--video chahiye (ya --ass-only use karo)")
    burn(a.video, tmp_ass, a.out)
    os.remove(tmp_ass)
    print("wrote", a.out)


if __name__ == "__main__":
    main()
