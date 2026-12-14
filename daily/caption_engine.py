#!/usr/bin/env python3
"""
caption_engine.py - two-tier ASS captions matching the measured reference style.

Reference: "Speed Can't Believe GTA 6 Has This" (720x1280). Measured spec:
  work/daily/2026-12-12/capv2/REF_STYLE_SPEC.md

Style per group (1080x1920 render canvas):
  - context line: ALL CAPS, white, dark outline + soft shadow, cap height ~30 px
  - keyword line: ALL CAPS, one solid colour, coloured glow + dark edge,
    cap height ~80 px, colour cycles blue -> green -> red per group
  - whole block centred around y=960, no background plate
  - keyword pop: 85% -> 100% scale over 100 ms, then hold (no fade in, no slide)
  - exit: cut with at most an 80 ms fade
  - group = keyword line + context line, on screen 0.5 s .. 1.9 s

libass note: this ffmpeg/libass build scales glyphs by frame_width/PlayResY
(= 0.5625 for a 1080x1920 frame with PlayResY 1920). Font sizes below are
therefore pre-multiplied by 1/0.5625 so the rendered cap heights hit the spec.

Usage:
  python3 daily/caption_engine.py --json3 audio.en.json3 --start 108.5 \
      --duration 20 --out capv2/test_capv2.ass --audit
  python3 daily/caption_engine.py --json3 ... --moments moments.json --idx 1 ...
"""

import argparse
import json
import os
import re
import statistics
import sys

# ---------------------------------------------------------------- constants

CANVAS_W, CANVAS_H = 1080, 1920

# 0.5625 = frame_width / PlayResY for 1080x1920 with PlayResY 1920 (libass DAR quirk)
DAR_COMP = CANVAS_W / CANVAS_H  # 0.5625

# target ink (cap) heights in frame pixels, from the measured reference
CAP_KEY = 88.0   # ref keyword line = 89 px total ink at 1080x1920 (4.64%H)
CAP_CTX = 36.0   # ref context line = 36 px total ink (1.88%H)
POPPINS_CAP_RATIO = 0.710  # cap height / em, measured from Poppins-ExtraBold.ttf

FS_KEY = round(CAP_KEY / POPPINS_CAP_RATIO / DAR_COMP)   # 201
FS_CTX = round(CAP_CTX / POPPINS_CAP_RATIO / DAR_COMP)   # 75

# \pos anchors (an5 centres the line box, not the ink; offsets measured from render)
KEY_Y = 990    # -> keyword ink centre ~979
CTX_Y = 922    # -> context ink centre ~916, block centre ~= 960
MAX_TEXT_W = 1000

# keyword colours sampled from the reference (BGR for ASS: &HAABBGGRR)
COLOR_RGB = ["76A6EA", "75FF75", "D63131"]
KEY_COLORS = [
    "&H00EAA676",  # #76A6EA
    "&H0075FF75",  # #75FF75
    "&H003131D6",  # #D63131
]

MIN_DUR = 0.5
MAX_DUR = 1.6
TARGET_DUR = 0.85
MAX_WORDS = 4
MAX_CTX = 4
GAP_BREAK = 0.32

STOP = set("""A AN THE AND BUT OR SO TO OF IN ON AT IT IS ARE WAS WERE BE BEEN AM
I ME MY WE US YOU YOUR HE SHE THEY THEM THIS THAT THESE THOSE WHAT WHY HOW WHO WHEN
OH OK OKAY UM UH AH YEAH YEP NO NOT JUST LIKE RIGHT THERE HERE NOW THEN WELL
HEY WAIT GUYS GUY DUDE BRO OW OOF HMM MM""".split())

# ---------------------------------------------------------------- words


def _clean_token(tok):
    """Uppercase display text, punctuation stripped, apostrophes kept."""
    tok = tok.replace(">>", " ").replace("\n", " ")
    tok = re.sub(r"\[[^\]]*\]", "", tok)
    tok = re.sub(r"[^A-Za-z0-9'$%&+\-]", "", tok)
    return tok.strip("'-").upper()


def load_words(json3_path, start_s, end_s):
    """Word list [{s,e,text,brk}] clipped to [start_s,end_s]; brk = sentence end."""
    with open(json3_path, encoding="utf-8") as f:
        j = json.load(f)
    raw = []
    for ev in j.get("events", []):
        t_ev = ev.get("tStartMs", 0) / 1000.0
        dur_ev = ev.get("dDurationMs", 0) / 1000.0
        segs = ev.get("segs") or []
        for idx, seg in enumerate(segs):
            txt = seg.get("utf8", "")
            clean = re.sub(r"\[[^\]]*\]", "", txt.replace("\n", " ")).strip()
            if not clean:
                continue
            off = seg.get("tOffsetMs", 0) / 1000.0
            w_s = t_ev + off
            if idx + 1 < len(segs):
                w_e = t_ev + segs[idx + 1].get("tOffsetMs", 0) / 1000.0
            else:
                w_e = t_ev + max(dur_ev, 0.35)
            w_e = max(w_s + 0.12, min(w_e, w_s + 0.85))
            if w_e <= start_s or w_s >= end_s:
                continue
            brk = bool(re.search(r"[.?!]", clean))
            for tok in clean.split():
                text = _clean_token(tok)
                if not text:
                    continue
                raw.append({
                    "s": max(w_s, start_s),
                    "e": min(w_e, end_s),
                    "text": text,
                    "brk": brk,
                })
    # monotonic: no word ends after the next one starts
    for i in range(len(raw) - 1):
        if raw[i]["e"] > raw[i + 1]["s"]:
            raw[i]["e"] = raw[i + 1]["s"]
        if raw[i]["e"] <= raw[i]["s"]:
            raw[i]["e"] = raw[i]["s"] + 0.1
    return raw


# ---------------------------------------------------------------- grouping


def _keyword_index(group):
    best_i, best_score = 0, -1
    for i, w in enumerate(group):
        core = w["text"]
        score = len(core) + (3 if core not in STOP else 0)
        if score >= best_score:
            best_i, best_score = i, score
    return best_i


def build_groups(words, clip_dur):
    """Group words into caption groups with display windows in [0.5,1.6] s."""
    if not words:
        return []
    # 1) greedy grouping: max 5 words, break on pause / sentence end / long span
    raw, cur = [], []
    for w in words:
        if cur:
            gap = w["s"] - cur[-1]["e"]
            span = w["e"] - cur[0]["s"]
            if (len(cur) >= MAX_WORDS or gap > GAP_BREAK or cur[-1]["brk"]
                    or span > MAX_DUR or (span >= TARGET_DUR and len(cur) >= 2)):
                raw.append(cur)
                cur = []
        cur.append(w)
    if cur:
        raw.append(cur)

    # 2) split any group whose spoken span exceeds MAX_DUR
    split = []
    for g in raw:
        while len(g) > 1 and g[-1]["e"] - g[0]["s"] > MAX_DUR:
            mid = (g[0]["s"] + g[-1]["e"]) / 2
            k = min(range(1, len(g)), key=lambda i: abs(g[i]["s"] - mid))
            split.append(g[:k])
            g = g[k:]
        split.append(g)
    groups = split

    # 3) repair groups that cannot reach MIN_DUR: pull words from the next group
    i = 0
    while i < len(groups):
        g = groups[i]
        nxt = groups[i + 1][0]["s"] if i + 1 < len(groups) else clip_dur
        dur = min(g[-1]["e"] + 0.06, g[0]["s"] + MAX_DUR, nxt) - g[0]["s"]
        if dur < MIN_DUR and i + 1 < len(groups):
            ng = groups[i + 1]
            while (ng and len(g) < MAX_WORDS
                   and (ng[0]["s"] - g[0]["s"]) < MIN_DUR):
                g.append(ng.pop(0))
            if not ng:
                groups.pop(i + 1)
        i += 1

    # 4) display windows
    out = []
    for i, g in enumerate(groups):
        start = g[0]["s"]
        nxt = groups[i + 1][0]["s"] if i + 1 < len(groups) else clip_dur
        end = min(max(g[-1]["e"] + 0.06, start + MIN_DUR), start + MAX_DUR, nxt)
        if i + 1 == len(groups):
            end = min(max(g[-1]["e"] + 0.06, start + MIN_DUR), start + MAX_DUR, clip_dur)
        if end - start < MIN_DUR:
            end = min(nxt, start + MIN_DUR)
        if end - start < MIN_DUR - 1e-6:
            # clip end cut the window short: hold the previous caption instead
            if out:
                out[-1]["end"] = max(out[-1]["end"], start + MIN_DUR)
            continue
        if end <= start:
            continue
        ki = _keyword_index(g)
        out.append({
            "start": start,
            "end": end,
            "keyword": g[ki]["text"],
            "context": [w["text"] for j, w in enumerate(g) if j != ki][:MAX_CTX],
            "words": len(g),
            "color": KEY_COLORS[len(out) % len(KEY_COLORS)],
        })
    return out


# ---------------------------------------------------------------- ass writer


def ass_time(sec):
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    return "%d:%02d:%05.2f" % (h, m, sec % 60)


def _fit_fs(text, fs):
    """Shrink font size so an estimated line width stays inside MAX_TEXT_W."""
    est = len(text) * 0.66 * fs * DAR_COMP
    if est <= MAX_TEXT_W:
        return fs
    return max(40, int(fs * MAX_TEXT_W / est))


ASS_HEADER = """[Script Info]
; generated by daily/caption_engine.py - two-tier reference caption style
; font sizes are pre-compensated for libass DAR scaling (0.5625 at 1080x1920)
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Ctx,Poppins ExtraBold,{fs_ctx},&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,-1,0,0,0,100,100,0,0,1,4,3,5,40,40,0,1
Style: KeyGlow,Poppins ExtraBold,{fs_key},&H00FFFFFF,&H00FFFFFF,&H00FFFFFF,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,20,20,0,1
Style: KeyEdge,Poppins ExtraBold,{fs_key},&H00000000,&H00000000,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,4,0,5,20,20,0,1
Style: KeyFill,Poppins ExtraBold,{fs_key},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,20,20,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""

POP = ""   # reference caption switches in 1 frame @30fps (<=33 ms): no scale pop


def ass_events(groups):
    """Dialogue lines only (for callers that own their own ASS header)."""
    return write_ass(groups, None)


def write_ass(groups, out_path):
    lines = [ASS_HEADER.format(fs_ctx=FS_CTX, fs_key=FS_KEY)]
    for g in groups:
        s, e = ass_time(g["start"]), ass_time(g["end"])
        color = g["color"]
        kw = g["keyword"]
        fs_k = _fit_fs(kw, FS_KEY)
        # always set the size inline: callers own the header and may use another fs
        base = r"\an5\pos(540,%d)\fs%d\fad(30,30)" % (KEY_Y, fs_k)
        l2 = r"{%s%s}%s" % (base, POP, kw)
        l3 = r"{%s%s\c%s&}%s" % (base, POP, color, kw)
        lines.append("Dialogue: 2,%s,%s,KeyEdge,,0,0,0,,%s" % (s, e, l2))
        lines.append("Dialogue: 3,%s,%s,KeyFill,,0,0,0,,%s" % (s, e, l3))
        if g["context"]:
            ctx = " ".join(g["context"])
            fs_c = _fit_fs(ctx, FS_CTX)
            tag = r"\an5\pos(540,%d)\fs%d\fad(30,30)" % (CTX_Y, fs_c)
            lines.append("Dialogue: 0,%s,%s,Ctx,,0,0,0,,{%s}%s" % (s, e, tag, ctx))
    body = lines[1:]
    if out_path is None:
        return body
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    return body


# ---------------------------------------------------------------- audit


def audit(groups, words):
    durs = [g["end"] - g["start"] for g in groups]
    if not durs:
        return {"count": 0}
    return {
        "count": len(groups),
        "words": len(words),
        "min": min(durs),
        "median": statistics.median(durs),
        "mean": round(statistics.mean(durs), 3),
        "max": max(durs),
        "under_0_5": sum(1 for d in durs if d < 0.5 - 1e-6),
        "over_1_6": sum(1 for d in durs if d > 1.6 + 1e-6),
        "max_words": max(g["words"] for g in groups),
        "max_ctx": max(len(g["context"]) for g in groups),
        "colors": [g["color"] for g in groups[:6]],
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description="two-tier reference caption engine")
    ap.add_argument("--json3", required=True)
    ap.add_argument("--start", type=float, default=None)
    ap.add_argument("--duration", type=float, default=None)
    ap.add_argument("--moments", default=None, help="moments.json (start comes from --idx)")
    ap.add_argument("--idx", type=int, default=1)
    ap.add_argument("--offset", type=float, default=0.0, help="clip offset in output timeline")
    ap.add_argument("--out", required=True)
    ap.add_argument("--audit", action="store_true")
    a = ap.parse_args(argv)

    start, dur = a.start, a.duration
    if a.moments:
        m = json.load(open(a.moments, encoding="utf-8"))
        mom = [x for x in m["moments"] if x["idx"] == a.idx][0]
        start = mom["start"] if start is None else start
        dur = m.get("clip_duration") if dur is None else dur
    if start is None or dur is None:
        ap.error("need --start and --duration (or --moments/--idx)")
    end = start + dur

    words = load_words(a.json3, start, end)
    for w in words:
        w["s"] = max(0.0, w["s"] - start + a.offset)
        w["e"] = max(w["s"] + 0.1, w["e"] - start + a.offset)
    groups = build_groups(words, dur + a.offset)

    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    write_ass(groups, a.out)
    if a.audit:
        print(json.dumps(audit(groups, words), indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
