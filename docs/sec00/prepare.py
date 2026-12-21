from pathlib import Path
import hashlib
import subprocess
import zipfile

for line in Path("../docs/sec00/SHA256SUMS").read_text().splitlines():
    if line.startswith("#"):
        continue
    name, digest, url = line.split()
    file = Path(url.split("/")[-1])
    if not file.exists():
        subprocess.run(["curl.exe", "-fsSL", "--proto", "=https", "--proto-redir", "=https",
                        "-o", str(file), url], check=True)
    with file.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != digest:
            raise ValueError(name)
    if file.suffix != ".exe":
        with zipfile.ZipFile(file) as archive:
            if archive.testzip():
                raise ValueError(name)
            if name in {"java", "clamav", "zaproxy", "gitleaks", "trivy"} and not Path(name).exists():
                archive.extractall(name)
    print(name, "OK")
