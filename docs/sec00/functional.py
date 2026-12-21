"""Run from .sec00 with the original tools."""
import http.server, json, os, subprocess, threading, zipfile
from pathlib import Path

def run(*args, code=0):
    r = subprocess.run(args, timeout=120, capture_output=True, text=True)
    if r.returncode != code:
        raise RuntimeError((r.returncode, r.stderr[-500:], r.stdout[-500:]))
    return r.stdout

cache = Path("synthetic/osv-scalibr/PyPI")
cache.mkdir(parents=True, exist_ok=True)
os.environ["OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY"] = str(Path("synthetic").resolve())
data = dict(id="SEC00-2099-1", modified="2025-01-01T00:00:00Z", summary="synthetic",
            affected=[dict(package=dict(ecosystem="PyPI", name="secfixture"), versions=["1.0.0"])])
with zipfile.ZipFile(cache/"all.zip","w") as z:
    z.writestr("SEC00-2099-1.json",json.dumps(data))
Path("synthetic/requirements.txt").write_text("secfixture==1.0.0\n")
out=run("./osv-scanner_windows_amd64.exe","scan","source","--offline","--lockfile",
        "requirements.txt:synthetic/requirements.txt","--format","json",code=1)
if "SEC00-2099-1" not in out:
    raise ValueError("OSV mismatch")
print("OSV matched SEC00-2099-1")
Path("tf").mkdir(exist_ok=True)
Path("tf/Dockerfile").write_text("FROM alpine:3.20\n")
run("trivy/trivy.exe","config","--skip-check-update","--format","json","-o","tr.json","tf")
ids={m["ID"] for r in json.loads(Path("tr.json").read_bytes())["Results"] for m in r["Misconfigurations"]}
if not {"DS-0002","DS-0026"} <= ids:
    raise ValueError(ids)
print(sorted(ids))

seen=[]
class Fixture(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        seen.append(self.path)
        self.send_response(204)
        self.end_headers()

with http.server.HTTPServer(("127.0.0.1",0), Fixture) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url=f"http://127.0.0.1:{server.server_port}"
    plan={"env":{"contexts":[{"name":"local","urls":[url]}]},
          "jobs":[{"type":"requestor","requests":[{"url":url+"/sec00","method":"GET","responseCode":204}]}]}
    Path("plan.yaml").write_text(json.dumps(plan))
    log=run("java/jdk-17.0.21.1+2-jre/bin/java.exe","-jar","zaproxy/ZAP_2.17.1/zap-2.17.1.jar",
            "-dir",str(Path("zaphome").resolve()),"-cmd","-silent","-autorun",str(Path("plan.yaml").resolve()))
    server.shutdown()
    if "/sec00" not in seen:
        raise ValueError(log[-500:])
    print("ZAP requestor GET /sec00 204")
