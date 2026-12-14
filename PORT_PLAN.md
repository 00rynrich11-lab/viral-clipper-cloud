# Port plan — viral-clipper → GitHub Actions ubuntu-latest

Audit of the original tree and the decisions behind this slim copy.

## Dependency inventory (read from the actual imports)

| Kind | Item | Needed? |
|---|---|---|
| Python | stdlib only for `auto_clipper.py`, `daily/*.py`, `youtube_uploader.py` | yes |
| pip | `yt-dlp` (binary calls + search) | yes |
| pip | `youtube-transcript-api` (subtitle fallback in `daily/transcript.py`) | yes |
| pip | `google-api-python-client`, `google-auth*` | **no** — Data API and OAuth are raw `urllib` calls |
| pip | `requests` | no — never imported |
| Binary | `ffmpeg` / `ffprobe` | yes |
| Binary | `node` | yes — every yt-dlp call passes `--js-runtimes node` |
| Binary | `rclone` | no — legacy Drive sync, unused by `daily.py` |
| Models | none | no whisper, no GPU |

## Size accounting (original repo ≈ 3.0 GB)

Shipped: `auto_clipper.py`, `youtube_uploader.py`, `daily/*.py` + `roster.json`,
`assets/` → **917 KB** (767 KB of that is fonts + SFX).

Excluded: `work/` 1.5 GB, `campaign/` 1.4 GB, `ult_campaign/` 20 MB, `raw/` 20 MB,
`tools/` 19 MB, `resources/` 15 MB, `preview_*.mp4` 15 MB, `pack*`, `check/`,
`brett_campaign/`, `__pycache__/`, `channels.json` (only used by the standalone
`auto_clipper.py` entrypoint, not by `daily.py`).

## Portability changes applied to this copy

1. `daily/daily.py` — `TMP_BASE` (env `CLIP_TMPDIR`, else `/sdcard/Download/tmp` if it
   exists) and `DELIVERY_DIR` (env `CLIP_OUTDIR`, default `/sdcard/Download/gta6cams`).
   Empty `CLIP_OUTDIR` skips the gallery copy instead of crashing.
2. `daily/kinetic_captions.py` — ass temp file honours `CLIP_TMPDIR`, then the old
   `/sdcard` path, then `tempfile.gettempdir()`.
3. `youtube_uploader.py` — credentials come from `YT_CLIENT_SECRET_JSON` /
   `YT_TOKEN_JSON`, written to `client_secret.json` and `work/yt_token.json` at runtime
   (mode 0600). Phone-only upload-dir globbing removed. `--auth` interactive flow kept.

Original files were not modified; only this copy carries the patches.

## Secrets handling

`YT_CLIENT_SECRET_JSON` and `YT_TOKEN_JSON` are the only secrets. `.gitignore` blocks
`client_secret*.json`, `work/yt_token.json`, `*.pem`, `*.key`, `.env`. The workflow
commits only `work/daily/ledger.json` and per-day `meta.json`.

## Remaining risks

1. **OAuth publishing status** — if the Google app stays in "Testing", refresh tokens
   expire after 7 days and uploads fail with `invalid_grant`. Set it to "In production".
2. **Token minting is interactive** on the phone (`--auth` needs a browser). Mint there
   once, paste the token JSON into the repo secret.
3. **Account policy** — the scheduled job publishes to YouTube unattended; the daily cap
   (`DAILY_MAX = 5`) and ledger idempotency are the only guards. Keep `--privacy unlisted`
   for the first runs.
4. **Runner limits** — 6 h job cap, 14 GB disk. A 4 h source at max quality is fine; the
   code already caps source duration at 4 h.
5. **Public vs private repo** — private repos burn paid minutes (~3.6k-5.4k min/month
   for 4 runs/day). Public is free but the code becomes visible; no secrets are in it.

## Still phone-only

- Interactive OAuth (`--auth`) and the `@sdcard` gallery delivery.
- `preview_shot1.mp4`, `campaign/`, `work/` history, and the local check scripts.
- Anything that reads `channels.json` (standalone `auto_clipper.py` runs).

## Verification log

### Run 49284126350 — render-only, MAX_CLIPS=1, NO_UPLOAD=true — **failure**

Scanned fine (`8 source candidates, 23 trending shorts`), then the only attempted clip
died at download:

```
auto: prep failed Oi8d-APzFS4: audio download failed:
ERROR: [youtube] Oi8d-APzFS4: Sign in to confirm you're not a bot.
  Use --cookies-from-browser or --cookies for the authentication.
auto: nothing usable
```

Steps: `Run pipeline` = success (it exits 0 on "nothing usable"), `Assert a clip was
rendered` = failure (`no mp4 rendered — scan/prep produced no usable clip`),
`Upload clips as artifacts` = failure (`No files were found ... work/daily/**/ready/**/*.mp4`).
No upload ran (only `NO_UPLOAD=true`, no `uploaded` log line).

**Blocker 6 — YouTube bot check on datacenter IPs.** GitHub-hosted runners are flagged;
yt-dlp needs authenticated cookies. The workflow has no cookie input at all (only
`YT_CLIENT_SECRET_JSON` / `YT_TOKEN_JSON` for the upload API, which do not help yt-dlp).
Fix: add a `YT_COOKIES` secret (Netscape `cookies.txt` exported from a logged-in
browser) → write it to `state/cookies.txt` at 0600 in the workflow and pass
`--cookies state/cookies.txt` to every yt-dlp call in `daily/source.py` / `audio fetch`.
Standard mitigation, not a code defect. Public/unlisted videos still hit this.
