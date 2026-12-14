#!/usr/bin/env python3
"""
Direct YouTube Data API v3 Shorts Uploader (Pure Python stdlib, zero pip deps).
"""
import argparse
import http.server
import json
import os
import urllib.parse
import urllib.request

BASE = os.path.dirname(os.path.abspath(__file__))
SECRET_PATH = os.path.join(BASE, "client_secret.json")
TOKEN_PATH = os.path.join(BASE, "work/yt_token.json")
SCOPE = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly"
REDIRECT_URI = "http://localhost:8765"

# Headless runners (CI) have no OAuth files: the JSON comes from env and is
# written to the same paths the phone flow already uses.
SECRET_ENV = "YT_CLIENT_SECRET_JSON"
TOKEN_ENV = "YT_TOKEN_JSON"


def _materialise(env_name, dest):
    """Write env JSON to `dest` (0600) if the env var is set. True if dest is usable."""
    raw = (os.environ.get(env_name) or "").strip()
    if raw:
        os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
        with open(dest, "w", encoding="utf-8") as f:
            f.write(raw)
        try:
            os.chmod(dest, 0o600)
        except OSError:
            pass
    return os.path.exists(dest)


def find_client_secret():
    if _materialise(SECRET_ENV, SECRET_PATH):
        return SECRET_PATH
    raise FileNotFoundError(f"No client secret: set {SECRET_ENV} or place client_secret.json next to the code.")


def load_client():
    raw = json.load(open(find_client_secret(), encoding="utf-8"))
    cfg = raw.get("installed") or raw.get("web") or raw
    return cfg["client_id"], cfg["client_secret"], cfg.get("token_uri", "https://oauth2.googleapis.com/token")


def build_auth_url():
    client_id, _, _ = load_client()
    params = urllib.parse.urlencode({
        "client_id": client_id,
        "redirect_uri": REDIRECT_URI,
        "response_type": "code",
        "scope": SCOPE,
        "access_type": "offline",
        "prompt": "consent",
    })
    return f"https://accounts.google.com/o/oauth2/v2/auth?{params}"


def exchange_token(payload, token_uri):
    data = urllib.parse.urlencode(payload).encode("utf-8")
    req = urllib.request.Request(token_uri, data=data, method="POST")
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read().decode("utf-8"))


def save_code_as_token(code):
    client_id, client_secret, token_uri = load_client()
    tok = exchange_token({
        "code": code,
        "client_id": client_id,
        "client_secret": client_secret,
        "redirect_uri": REDIRECT_URI,
        "grant_type": "authorization_code",
    }, token_uri)
    os.makedirs(os.path.dirname(TOKEN_PATH), exist_ok=True)
    with open(TOKEN_PATH, "w", encoding="utf-8") as f:
        json.dump(tok, f, indent=2)
    print(f"Saved token to {TOKEN_PATH}", flush=True)
    try:
        ch = get_channel_info()
        print(f"Connected YouTube channel: {ch}", flush=True)
    except Exception as exc:
        print(f"Token saved (channel check note: {exc})", flush=True)


def authorize():
    auth_url = build_auth_url()
    print(f"AUTH_URL: {auth_url}", flush=True)

    code_holder = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/go":
                self.send_response(302)
                self.send_header("Location", auth_url)
                self.end_headers()
                return
            qs = urllib.parse.parse_qs(parsed.query)
            if "code" in qs:
                code_holder["code"] = qs["code"][0]
                self.send_response(200)
                self.send_header("Content-Type", "text/html")
                self.end_headers()
                self.wfile.write(b"<h2>YouTube Connected! You can go back to AntiGem chat now.</h2>")
            else:
                self.send_response(400)
                self.end_headers()
                self.wfile.write(b"Missing code parameter.")

        def log_message(self, *args):
            pass

    srv = http.server.HTTPServer(("127.0.0.1", 8765), Handler)
    srv.timeout = 600
    while "code" not in code_holder:
        srv.handle_request()
    srv.server_close()
    save_code_as_token(code_holder["code"])


def get_access_token():
    if not _materialise(TOKEN_ENV, TOKEN_PATH):
        raise FileNotFoundError(f"Not authorized yet. Set {TOKEN_ENV} or run with --auth first.")
    tok = json.load(open(TOKEN_PATH, encoding="utf-8"))
    client_id, client_secret, token_uri = load_client()
    if "refresh_token" in tok:
        refreshed = exchange_token({
            "client_id": client_id,
            "client_secret": client_secret,
            "refresh_token": tok["refresh_token"],
            "grant_type": "refresh_token",
        }, token_uri)
        tok["access_token"] = refreshed["access_token"]
        with open(TOKEN_PATH, "w", encoding="utf-8") as f:
            json.dump(tok, f, indent=2)
    return tok["access_token"]


def get_channel_info():
    token = get_access_token()
    req = urllib.request.Request(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        headers={"Authorization": f"Bearer {token}"},
    )
    with urllib.request.urlopen(req) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    items = data.get("items") or []
    if not items:
        return "No channel found on this Google account"
    sn = items[0]["snippet"]
    return f"{sn.get('title')} ({sn.get('customUrl', items[0]['id'])})"


def upload_video(file_path, title, description="", privacy="private", tags=None, publish_at=None):
    token = get_access_token()
    size = os.path.getsize(file_path)
    snippet = {
        "title": title[:100],
        "description": description or f"{title}\n#Shorts #Gaming #Viral",
        "categoryId": "20",
    }
    if tags:
        snippet["tags"] = tags
    status = {"privacyStatus": "private" if publish_at else privacy, "selfDeclaredMadeForKids": False}
    if publish_at:
        status["publishAt"] = publish_at
    meta = json.dumps({
        "snippet": snippet,
        "status": status,
    }).encode("utf-8")

    init_req = urllib.request.Request(
        "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
        data=meta,
        method="POST",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Length": str(size),
            "X-Upload-Content-Type": "video/mp4",
        },
    )
    with urllib.request.urlopen(init_req) as resp:
        upload_url = resp.headers["Location"]

    with open(file_path, "rb") as f:
        video_bytes = f.read()
    up_req = urllib.request.Request(
        upload_url,
        data=video_bytes,
        method="PUT",
        headers={"Content-Type": "video/mp4", "Content-Length": str(size)},
    )
    with urllib.request.urlopen(up_req) as resp:
        res = json.loads(resp.read().decode("utf-8"))
    actual_privacy = (res.get("status") or {}).get("privacyStatus", privacy)
    print(f"Uploaded: https://youtube.com/shorts/{res.get('id')} (privacy={actual_privacy})", flush=True)
    return res


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--auth", action="store_true", help="Start local callback and print auth URL")
    ap.add_argument("--auth-url", action="store_true", help="Print auth URL only")
    ap.add_argument("--exchange", help="Paste full callback URL or code manually")
    ap.add_argument("--channel", action="store_true", help="Show connected channel")
    ap.add_argument("--file", help="Path to MP4 file to upload")
    ap.add_argument("--title", default="Insane Viral Moment #Shorts")
    ap.add_argument("--description", default="")
    ap.add_argument("--privacy", default="private", choices=["private", "unlisted", "public"])
    ap.add_argument("--publish-at", help="ISO-8601 UTC publishAt time for native YouTube scheduling (e.g. 2026-11-30T11:00:00Z)")
    args = ap.parse_args()

    if args.auth_url:
        print(build_auth_url())
    elif args.auth:
        authorize()
    elif args.exchange:
        val = args.exchange.strip()
        if "code=" in val:
            val = urllib.parse.parse_qs(urllib.parse.urlparse(val).query)["code"][0]
        save_code_as_token(val)
    elif args.channel:
        print(get_channel_info())
    elif args.file:
        upload_video(args.file, args.title, args.description, args.privacy, publish_at=args.publish_at)
    else:
        ap.print_help()
