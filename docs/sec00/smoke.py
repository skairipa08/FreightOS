"""Run from the ignored .sec00 directory on Windows."""
import json
import os
from pathlib import Path
import subprocess

def run(*args, expected="", code=0):
    result = subprocess.run(args, capture_output=True, text=True, timeout=120)
    output = result.stdout + result.stderr
    if result.returncode != code or expected not in output:
        raise RuntimeError((args[0], result.returncode, output[-700:]))
    print(args[0], expected, result.returncode)

Path("sample.py").write_text("print(123456)\n")
Path("rule.json").write_text(json.dumps({"rules": [dict(id="synthetic", languages=["python"],
    pattern="print(123456)", message="fixture", severity="WARNING")]}))
run(".venv/Scripts/semgrep.exe", "scan", "--metrics=off", "--disable-version-check",
    "--no-git-ignore", "--error", "--config=rule.json", "sample.py", expected="synthetic", code=1)
Path("workflow").mkdir(exist_ok=True)
Path("workflow/check.yml").write_text("name: fixture\non: push\npermissions: {}\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hello\n")
run(".venv/Scripts/zizmor.exe", "--offline", "workflow/check.yml")
run(".venv/Scripts/python.exe", "-c", """import schemathesis
schema=schemathesis.openapi.from_dict({'openapi':'3.0.3','info':{'title':'x','version':'1'},
'paths':{'/fixture':{'get':{'responses':{'200':{'description':'ok'}}}}}})
print(schema['/fixture']['GET'].Case().method)""", expected="GET")
Path("fixture").mkdir(exist_ok=True)
Path("fixture/data.txt").write_text("synthetic sample")
run("gitleaks/gitleaks.exe", "dir", "--no-banner", "fixture", expected="no leaks")
run("./osv-scanner_windows_amd64.exe", "--version", expected="2.8.0")
run("trivy/trivy.exe", "--version", expected="0.77.0")
Path("fixture.ndb").write_text("Fixture:0:*:73796e7468657469632073616d706c65\n")
run("clamav/clamav-1.5.5.win.x64/clamscan.exe", "-d", "fixture.ndb", "fixture/data.txt", expected="FOUND", code=1)
run("java/jdk-17.0.21.1+2-jre/bin/java.exe", "-jar", "zaproxy/ZAP_2.17.1/zap-2.17.1.jar",
    "-dir", str(Path("zaphome").resolve()), "-cmd", "-silent", "-version", expected="2.17.1")
run("node", "-e", """const fc=require('fast-check')
fc.assert(fc.property(fc.integer(),n=>n+0===n),{seed:42,numRuns:100})
console.log(fc.__version, typeof require('testcontainers').GenericContainer)""", expected="5.0.1 function")
run("node", "-e", """require(process.argv[1]+'/node_modules/@playwright/test').chromium.launch().then(async b=>{
try { const p=await b.newPage(); await p.setContent('<title>SEC00</title>'); console.log(await p.title()) }
finally {await b.close()} })""", os.getenv("PW_ROOT","D:/FreightOS"), expected="SEC00")
