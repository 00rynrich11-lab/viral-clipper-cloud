#!/usr/bin/env python3
"""One place that decides which YouTube player client every yt-dlp call uses.

Why this exists
---------------
YouTube's 2026 players hand datacenter IPs (GitHub Actions runners) a
"Sign in to confirm you're not a bot" wall on the browser-ish clients, while the
TV client still serves the full format ladder. The client is therefore a
per-run, per-environment decision, not something to hardcode in each call site.

The knob is an env var, so a red run can be retried with a different client
without editing code:

  YTDLP_PLAYER_CLIENT      comma list for ``youtube:player_client``
                           (default ``tv,web_safari``; ``default`` = pass nothing)
  YTDLP_CLIENT_FALLBACKS   extra client groups, separated by ``;``, tried in
                           order when the preferred group is walled
                           (default ``tv; tv,web_safari; web_embedded; android_vr;
                           tv_simply; web_safari; ios; android; mweb; default``)
  YTDLP_IMPERSONATE        TLS/HTTP fingerprint to mimic via curl_cffi
                           (default ``chrome``; ``none`` disables it). YouTube
                           walls datacenter IPs by TLS fingerprint, so this is
                           the cheapest fix that needs no account cookies.
  YTDLP_JS_RUNTIMES        value for ``--js-runtimes`` (default ``node``)
  YTDLP_STATE_FILE         file remembering the group that worked last time
                           (default ``<repo>/state/tmp/ytdlp_client``)

No cookies are read or written here: cookie auth needs explicit human approval.
"""
import os

BASE = os.path.dirname(os.path.abspath(__file__))

DEFAULT_CLIENTS = os.environ.get("YTDLP_PLAYER_CLIENT", "tv,web_safari").strip() or "tv,web_safari"
DEFAULT_FALLBACKS = "tv; tv,web_safari; web_embedded; android_vr; tv_simply; web_safari; ios; android; mweb; default"
JS_RUNTIMES = os.environ.get("YTDLP_JS_RUNTIMES", "node").strip()
IMPERSONATE = os.environ.get("YTDLP_IMPERSONATE", "chrome").strip()
STATE_FILE = os.environ.get("YTDLP_STATE_FILE") or os.path.join(BASE, "state", "tmp", "ytdlp_client")

#: yt-dlp wants the last --extractor-args for an extractor to win, so callers that
#: pass their own keep it: we never override an explicit argument.
_EXTRACTOR_FLAG = "--extractor-args"


def _norm(spec):
    """'' means 'let yt-dlp pick its own clients' (the literal value ``default``)."""
    spec = (spec or "").strip()
    return "" if spec.lower() in ("", "default") else spec


def groups():
    """Candidate client groups, preferred first, duplicates removed."""
    raw = os.environ.get("YTDLP_CLIENT_FALLBACKS", DEFAULT_FALLBACKS)
    out, seen = [], set()
    for spec in [DEFAULT_CLIENTS, *raw.split(";")]:
        spec = _norm(spec)
        if spec.lower() not in seen:
            seen.add(spec.lower())
            out.append(spec)
    return out


def _known(spec):
    return (spec or "").lower() in {g.lower() for g in groups()}


def current():
    """Group that worked earlier in this run/state dir, else the preferred one."""
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            got = _norm(f.read())
        if _known(got):
            return got
    except OSError:
        pass
    return _norm(DEFAULT_CLIENTS)


def remember(spec):
    """Cache a working group so later calls in the same run skip the trial loop."""
    try:
        os.makedirs(os.path.dirname(STATE_FILE), exist_ok=True)
        with open(STATE_FILE, "w", encoding="utf-8") as f:
            f.write(_norm(spec) or "default")
    except OSError:
        pass


def attempts():
    """Groups to try, starting with the one already proven in this run."""
    cur = current()
    return [cur] + [g for g in groups() if g.lower() != cur.lower()]


def extractor_args(spec=None):
    """``youtube:player_client=...`` for the given (or currently chosen) group."""
    spec = current() if spec is None else _norm(spec)
    return f"youtube:player_client={spec}" if spec else None


def command(extra, spec=None, retries=None):
    """Full argv for yt-dlp: shared runtime, client and retry policy + ``extra``.

    An explicit ``--extractor-args`` inside ``extra`` wins (yt-dlp keeps the last
    one for an extractor), so per-attempt overrides stay possible.
    """
    cmd = ["yt-dlp"]
    if IMPERSONATE and IMPERSONATE.lower() not in ("none", "off", "0"):
        cmd += ["--impersonate", IMPERSONATE]
    if JS_RUNTIMES:
        cmd += ["--js-runtimes", JS_RUNTIMES]
    ea = extractor_args(spec)
    if ea and _EXTRACTOR_FLAG not in list(extra):
        cmd += [_EXTRACTOR_FLAG, ea]
    if retries is not None:
        cmd += ["--retries", str(retries), "--fragment-retries", str(retries)]
    cmd += [str(x) for x in extra]
    return cmd


def label(spec=None):
    """Short log tag, e.g. ``client=tv,web_safari`` or ``client=default``."""
    spec = current() if spec is None else _norm(spec)
    return f"client={spec or 'default'}"
