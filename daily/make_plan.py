#!/usr/bin/env python3
"""Build plan.json for daily.py render from prepared moments.json files.

Usage: python3 daily/make_plan.py [--max 5] [--duration 20] [--date YYYY-MM-DD]
Preview only: never uploads.
"""
import argparse
import glob
import json
import os

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date")
    ap.add_argument("--max", type=int, default=5)
    ap.add_argument("--duration", type=float, default=20.0)
    args = ap.parse_args()

    day = args.date or __import__("datetime").datetime.now(__import__("datetime").timezone(
        __import__("datetime").timedelta(hours=5, minutes=30))).strftime("%Y-%m-%d")
    day_dir = os.path.join(BASE, "work", "daily", day)
    docs = []
    for p in glob.glob(os.path.join(day_dir, "sources", "*", "moments.json")):
        d = json.load(open(p, encoding="utf-8"))
        if d.get("moments"):
            d["_path"] = p
            d["_top"] = max(m["score"] for m in d["moments"])
            docs.append(d)
    docs.sort(key=lambda d: d["_top"], reverse=True)

    plan = {"clips": [], "clip_duration_sec": args.duration, "fps": 60,
            "hook_duration_sec": 1.2, "video_format": "308+251"}
    used = {}
    for round_no in (0, 1):
        for d in docs:
            ranked = sorted(d["moments"], key=lambda m: m["score"], reverse=True)
            if len(ranked) <= round_no:
                continue
            m = ranked[round_no]
            u = used.setdefault(d["video_id"], [])
            if m["idx"] in u:
                continue
            u.append(m["idx"])
            plan["clips"].append({
                "video_id": d["video_id"],
                "source_url": d["url"],
                "streamer": d.get("streamer"),
                "layout": d.get("layout", "fit"),
                "idx": m["idx"],
                "start": m.get("start"),
                "score": m.get("score"),
                "text": (m.get("text") or "")[:120],
            })
            if len(plan["clips"]) >= args.max:
                break
        if len(plan["clips"]) >= args.max:
            break

    out = os.path.join(day_dir, "plan.json")
    os.makedirs(day_dir, exist_ok=True)
    json.dump(plan, open(out, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    print(f"plan: {len(plan['clips'])} clips -> {out}")
    for i, c in enumerate(plan["clips"], 1):
        print(f"  {i}. {c['streamer']:12} {c['video_id']} idx={c['idx']} score={c['score']} "
              f"t={c['start']}s | {c['text'][:60]}")


if __name__ == "__main__":
    main()
