"""Positive contracts only. Run with the SEC-00 venv against an isolated seeded fixture."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
from urllib.parse import urlsplit

import requests
import schemathesis


ROOT = Path(__file__).resolve().parents[2]
TOOLS = ROOT / ".sec00"
PATHS = ["/api/v1/health", "/api/v1/ready", "/api/v1/billing/pricing"]


def verify(origin, work):
    session = requests.Session()
    session.trust_env = False
    raw = session.get(origin + "/docs-json", timeout=10, allow_redirects=False)
    if raw.status_code != 200:
        raise RuntimeError("Local OpenAPI document unavailable")
    document = raw.json()
    document["servers"] = [{"url": origin}]
    schema = schemathesis.openapi.from_dict(document)
    for path in PATHS:
        time.sleep(1)
        case = schema[path]["GET"].Case()
        reply = case.call(base_url=origin, session=session, timeout=10, allow_redirects=False)
        if reply.status_code != 200:
            raise RuntimeError(f"Unexpected status on {path}")
        case.validate_response(reply)
        print(f"Schemathesis GET {path} passed", flush=True)

    if os.environ.get("SEC11_AUTH_CONTRACTS") == "true":
        headers = {"Origin": "http://127.0.0.1:3102"}
        login = session.post(origin + "/api/v1/auth/login", headers=headers,
                             json={"email": "owner@north.example.test",
                                   "password": os.environ["DEV_SEED_PASSWORD"]},
                             timeout=10, allow_redirects=False)
        if login.status_code != 200 or not session.cookies:
            raise RuntimeError("Synthetic login failed")
        try:
            for path in ("/api/v1/auth/me", "/api/v1/organizations"):
                reply = session.get(origin + path, timeout=10, allow_redirects=False)
                if reply.status_code != 200 or "no-store" not in reply.headers.get("Cache-Control", ""):
                    raise RuntimeError(f"Authenticated contract failed on {path} ({reply.status_code})")
                if path.endswith("/me") and (not login.json().get("id") or reply.json().get("id") != login.json()["id"]):
                    raise RuntimeError("Synthetic principal mismatch")
                if path.endswith("/organizations") and (
                        reply.json().get("total") != 1 or len(reply.json().get("items", [])) != 1):
                    raise RuntimeError("Missing synthetic scope")
                print(f"Authenticated GET {path} passed", flush=True)
        finally:
            logout = session.post(origin + "/api/v1/auth/logout", headers=headers,
                                  timeout=10, allow_redirects=False)
            if logout.status_code != 204:
                raise RuntimeError("Synthetic logout failed")
            session.cookies.clear()

    # Requestor checks the known readiness contract. No crawling or active scanning.
    plan = {"env": {"contexts": [{"name": "local", "urls": [origin]}]},
            "jobs": [{"type": "requestor", "requests": [
                {"url": origin + PATHS[1], "method": "GET", "responseCode": 200}
            ]}, {"type": "passiveScan-wait", "parameters": {"maxDuration": 1}}]}
    target = work / "plan.yaml"
    target.write_text(json.dumps(plan), encoding="utf-8")
    with (work / "zap.log").open("wb") as log:
        subprocess.run([str(TOOLS / "java/jdk-17.0.21.1+2-jre/bin/java.exe"), "-jar",
                        str(TOOLS / "zaproxy/ZAP_2.17.1/zap-2.17.1.jar"), "-dir", str(TOOLS / "zaphome"),
                        "-cmd", "-silent", "-autorun", str(target)], stdout=log, stderr=log,
                       timeout=180, check=True, cwd=TOOLS)
    print("ZAP local readiness request and passive queue completed")


def main():
    url = urlsplit(os.environ["DATABASE_URL"])
    if (os.getenv("NODE_ENV") != "test" or os.getenv("TEST_DATABASE_URL") != url.geturl()
            or url.hostname != "127.0.0.1" or url.path != "/freightos_test"):
        raise RuntimeError("Dedicated loopback test database required")
    with tempfile.TemporaryDirectory(dir=TOOLS) as folder:
        work = Path(folder)
        code = """require('./dist/src/app').createApp().then(async app => {
          const server = await app.listen(0, '127.0.0.1');
          require('node:fs').writeFileSync(process.env.PORT_FILE, String(server.address().port));
          process.stdin.resume();
          process.stdin.on('end', async () => { await app.close(); process.exit(0); });
        })"""
        port_file = work / "port"
        with (work / "api.log").open("wb") as log:
            api = subprocess.Popen(["node", "-e", code], cwd=ROOT / "apps/api", stdin=subprocess.PIPE,
                                   stdout=log, stderr=log, env={**os.environ, "SWAGGER_ENABLED": "true",
                                                              "PORT_FILE": str(port_file)})
            try:
                for _ in range(120):
                    if port_file.exists() or api.poll() is not None:
                        break
                    time.sleep(0.25)
                port = int(port_file.read_text())
                verify(f"http://127.0.0.1:{port}", work)
            finally:
                api.stdin.close()
                try:
                    api.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    api.kill()
                    api.wait()


if __name__ == "__main__":
    main()
