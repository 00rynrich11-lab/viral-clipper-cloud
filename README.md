# viral-clipper-cloud

Headless short-form clipper: finds fresh GTA 6 source videos, picks the loudest
moments, renders 1080x1920 @ 60 fps vertical clips with word-by-word captions and
SFX, and uploads them through the YouTube Data API v3.

This is the slim, portable copy of the pipeline. It runs on a stock Ubuntu machine
or a GitHub Actions `ubuntu-latest` runner; no phone, no GPU, no ML models.

## Pipeline

| Stage | Command | What it does |
|---|---|---|
| scan | `python3 daily/daily.py scan` | yt-dlp search + Data API metadata, ranks candidate sources |
| prep | `python3 daily/daily.py prep --url URL --streamer NAME` | downloads audio/subs, ranks reactive moments, writes `moments.json` |
| render | `python3 daily/daily.py render` | builds clips from `plan.json` (split-screen when facecam coords known) |
| upload | `python3 daily/daily.py upload --max 5 --privacy public` | QA gate, daily cap, ledger, resumable upload |
| auto | `python3 daily/daily.py auto --max 5 --no-upload` | scan → prep → render → upload in one pass |
| status | `python3 daily/daily.py status` | today's ledger and ready clips |

Render output lives in `work/daily/<YYYY-MM-DD>/`, ledger in
`work/daily/ledger.json`.

## Requirements

- Python 3.11+
- `ffmpeg` / `ffprobe` on PATH
- `yt-dlp` (installed from `requirements.txt`)
- `node` — yt-dlp is called with `--js-runtimes node` for signature solving
- `assets/` — Anton + Poppins fonts and the SFX set (shipped in this repo)

```bash
pip install -r requirements.txt
sudo apt-get install -y ffmpeg
mkdir -p ~/.fonts && cp assets/*.ttf ~/.fonts/ && fc-cache -f   # so libass finds Poppins
```

## Credentials

Nothing is read from disk by default. Two environment variables carry the OAuth
material; the uploader writes them to the usual paths at runtime with mode 0600.

| Variable | Content |
|---|---|
| `YT_CLIENT_SECRET_JSON` | full contents of the Google OAuth client secret JSON |
| `YT_TOKEN_JSON` | full contents of an authorised token JSON (needs `refresh_token`) |

Mint the token once interactively with `python3 youtube_uploader.py --auth`, then
store both files as repository secrets (or in your shell / CI secret store).

## Safe first run

Nothing is published without an explicit `--privacy public` **and** an upload step:

```bash
export CLIP_TMPDIR="$PWD/state/tmp"      # scratch dir
export CLIP_OUTDIR=""                    # empty = skip the "copy to gallery" step
python3 daily/daily.py auto --max 1 --no-upload   # render only, no upload
```

`CLIP_TMPDIR` and `CLIP_OUTDIR` default to the phone paths the Android build used,
so the same code runs on device unchanged.

## GitHub Actions

`.github/workflows/clip.yml` runs on a schedule (`17 13,15,17,19 * * *` UTC) and on
manual dispatch (inputs: clip count, privacy, render-only). Rendered MP4s are
attached as run artifacts (3-day retention) and the ledger is committed back so
runs stay idempotent.
