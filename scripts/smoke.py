#!/usr/bin/env python3
"""Exercise the packaged native renderer using an isolated profile and local page."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import tempfile
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from cef_locales import LANGUAGES


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(
            b"<!doctype html><title>Gesus package smoke</title><main><h1>Packaged renderer works</h1><input aria-label='smoke input'></main>"
        )

    def log_message(self, *_):
        pass


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--version", required=True)
    args = parser.parse_args()
    bundle = args.bundle.resolve()
    if (bundle / "Gesus.app").exists():
        binary = bundle / "Gesus.app/Contents/MacOS/gesus"
        mcp = binary.with_name("gesus-mcp")
    elif os.name == "nt":
        binary, mcp = bundle / "gesus.exe", bundle / "gesus-mcp.exe"
    else:
        binary, mcp = bundle / "gesus", bundle / "gesus-mcp"
    assert subprocess.check_output([str(mcp), "--version"], text=True).strip() == f"gesus-mcp {args.version}"
    server = ThreadingHTTPServer(("127.0.0.1", 0), Page)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def check_renderer(language: str) -> None:
        with tempfile.TemporaryDirectory(prefix="gesus-smoke-") as temporary:
            profile = Path(temporary)
            (profile / "preferences.json").write_text(json.dumps({"language": language}))
            env = os.environ | {"GESUS_PROFILE": str(profile)}
            flags = ["--disable-gpu", "--force-device-scale-factor=1"]
            if (bundle / "Gesus.app").exists():
                # A temporary profile alone still shares the macOS keychain.
                flags.append("--use-mock-keychain")
            elif os.name != "nt":
                flags += ["--ozone-platform=x11"]
            with (profile / "native.log").open("wb") as log:
                process = subprocess.Popen([str(binary), *flags], cwd=bundle, env=env, stdout=log, stderr=log)
                try:
                    deadline = time.monotonic() + 90
                    control = None
                    while time.monotonic() < deadline:
                        if process.poll() is not None:
                            raise RuntimeError("Browser exited before renderer was ready")
                        try:
                            control = json.loads((profile / "control.json").read_text())
                            break
                        except (OSError, ValueError):
                            time.sleep(0.2)
                    if not control:
                        raise TimeoutError("Control endpoint did not start")

                    def api(method, params=None):
                        request = urllib.request.Request(
                            control["url"] + "/api",
                            data=json.dumps(
                                {"method": method, "params": params or {}, "external": False}
                            ).encode(),
                            headers={
                                "Content-Type": "application/json",
                                "Authorization": "Bearer " + control["token"],
                            },
                        )
                        with urllib.request.urlopen(request, timeout=25) as response:
                            value = json.load(response)
                        if value.get("error"):
                            raise RuntimeError(value["error"])
                        return value.get("result", value)

                    assert api("state")["prefs"]["language"] == language
                    tab = api(
                        "browser.tabs", {"action": "create", "url": f"http://127.0.0.1:{server.server_port}/"}
                    )["tab_id"]
                    for _ in range(100):
                        snapshot = api("browser.snapshot", {"tab_id": tab})
                        if "Packaged renderer works" in json.dumps(snapshot):
                            break
                        time.sleep(0.2)
                    else:
                        raise RuntimeError("Packaged renderer failed to load the fixture")
                    api("window.close")
                    if process.wait(timeout=30) != 0:
                        raise RuntimeError("Browser did not exit cleanly")
                except BaseException:
                    process.kill()
                    process.wait(timeout=20)
                    print((profile / "native.log").read_text(errors="replace"))
                    raise

    try:
        for language in LANGUAGES:
            check_renderer(language)
    finally:
        server.shutdown()
        server.server_close()
    print(f"Packaged renderer and MCP passed: {args.version}")


if __name__ == "__main__":
    main()
