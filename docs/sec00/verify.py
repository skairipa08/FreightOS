"""Run from .sec00. Check release digests and upstream Git blob manifests."""
import concurrent.futures, hashlib, json, subprocess, zipfile
from pathlib import Path
from urllib.parse import unquote

def api(path):
    return json.loads(subprocess.check_output(["gh","api","repos/"+path]))

def check(line):
    name, expected, url = line.split()
    file = Path(url.split("/")[-1])
    with file.open("rb") as f:
        if hashlib.file_digest(f,"sha256").hexdigest()!=expected:
            raise ValueError(name)
    repo="/".join(url.split("/")[3:5])
    if "releases/download" in url:
        release=api(repo+"/releases/tags/"+url.split("/")[-2])
        asset=next(a for a in release["assets"] if a["name"]==file.name)
        if asset["digest"]!="sha256:"+expected or unquote(asset["browser_download_url"])!=unquote(url):
            raise ValueError(name)
        print(name,"release digest",asset["id"])
        return
    commit=api(repo+"/commits/"+file.name)
    tree=api(repo+"/git/trees/"+commit["commit"]["tree"]["sha"]+"?recursive=1")
    if tree["truncated"]:
        raise ValueError(name)
    blobs={a["path"]:a["sha"] for a in tree["tree"] if a["type"]=="blob"}
    with zipfile.ZipFile(file) as z:
        if z.comment.decode()!=commit["sha"]:
            raise ValueError(name)
        for entry in z.infolist():
            if entry.is_dir():
                continue
            content=z.read(entry)
            key=entry.filename.split("/",1)[1]
            digest=subprocess.run(["git", "hash-object", "--stdin"], input=content,
                                  capture_output=True, check=True).stdout.decode("ascii").strip()
            if blobs.pop(key,None)!=digest:
                raise ValueError((name,key))
    print(name,commit["sha"],"omitted",len(blobs),list(blobs)[:2])
    if name=="pgtap":
        # Export exclusions from .gitattributes at the pinned commit.
        if commit["sha"]!="968eb53a33114e83042b3bdb0c664b5b80cf8bdf" or set(blobs)!={
            ".gitattributes",".github/workflows/release.yml",".github/workflows/test.yml",
            ".gitignore","test/sql/.gitignore","tools/tocgen"}:
            raise ValueError(name)
        with zipfile.ZipFile(file) as z:
            Path("pgtap.control").write_bytes(z.read("pgtap-1.3.4/pgtap.control"))
            sql=z.read("pgtap-1.3.4/sql/pgtap.sql.in")
            Path("pgtap--1.3.4.sql").write_bytes(sql.replace(b"__OS__",b"linux").replace(b"__VERSION__",b"1.3"))
    elif blobs:
        raise ValueError(name)

with concurrent.futures.ThreadPoolExecutor(5) as pool:
    list(pool.map(check,(line for line in Path("../docs/sec00/SHA256SUMS").read_text().splitlines()
                         if not line.startswith("#"))))
