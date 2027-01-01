"""Read-only public probes. No login, AI requests, credentials or writes."""
import json
import sys
import time
from urllib.request import Request, urlopen

BASE = "https://vibe2ship-project.vercel.app"


def check(path):
    try:
        with urlopen(Request(BASE + path, headers={"User-Agent": "Lumina-Availability/1.0"}), timeout=15) as response:
            body = response.read(262145)
            if response.status != 200 or len(body) > 262144:
                return False
            if path == "/":
                return b"The Last-Minute Life Saver" in body and b'id="root"' in body
            data = json.loads(body)
            return data.get("status") == "ok" and data.get("databaseReady") is True
    except Exception:
        return False


def main():
    failed = False
    for path in ("/", "/api/health"):
        for attempt in (1, 2):
            ok = check(path)
            print(json.dumps({"path": path, "attempt": attempt, "ok": ok}))
            if ok:
                break
            if attempt == 1:
                time.sleep(5)
        else:
            failed = True
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
