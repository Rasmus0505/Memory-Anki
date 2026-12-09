from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
OPENAPI_URL = "http://127.0.0.1:8012/openapi.json"


def _wait_for_openapi(timeout_seconds: float = 120) -> None:
    deadline = time.monotonic() + timeout_seconds
    last_error: Exception | None = None
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(OPENAPI_URL, timeout=3) as response:
                if response.status == 200 and "application/json" in response.headers.get("Content-Type", ""):
                    payload = json.load(response)
                    if payload.get("openapi"):
                        return
        except (OSError, urllib.error.URLError, json.JSONDecodeError) as exc:
            last_error = exc
        time.sleep(1)
    raise RuntimeError(f"Shared service did not become ready at {OPENAPI_URL}: {last_error}")


def _run_pwa_smoke() -> None:
    print("[launcher-smoke] Running start-all.bat --smoke-test", flush=True)
    completed = subprocess.run(
        ["cmd.exe", "/d", "/c", str(REPO_ROOT / "start-all.bat"), "--smoke-test"],
        cwd=REPO_ROOT,
        timeout=300,
        check=False,
    )
    if completed.returncode != 0:
        raise RuntimeError(f"start-all.bat --smoke-test failed with exit code {completed.returncode}")
    _wait_for_openapi()
    print("[launcher-smoke] PWA launcher ready", flush=True)


def main() -> int:
    if os.name != "nt":
        print("[launcher-smoke] Skipped: Windows launchers are only available on Windows.")
        return 0
    try:
        _run_pwa_smoke()
    except (RuntimeError, subprocess.TimeoutExpired) as exc:
        print(f"[launcher-smoke] FAILED: {exc}", file=sys.stderr)
        return 1
    print("[launcher-smoke] All launcher smoke checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
