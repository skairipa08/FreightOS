"""Verify built images in an isolated, unpublished Docker network namespace."""
import pathlib
import re
import subprocess
import time
import uuid

OWNER_LABEL = "org.freightos.sec01.smoke"
ROOT = pathlib.Path(__file__).resolve().parents[2]
SIGNATURES = ROOT / ".sec00/audit/clam"
CLAM_IMAGE = "clamav/clamav:1.5.5@sha256:46eb6eaa5c37f92e472b9347090a5bb09f6d2ed57a0fce36af0843ddea98eddd"
CADDY_IMAGE = "caddy:2.11-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0"


def run(*args, check=True):
    result = subprocess.run(
        ["docker", *args], text=True, encoding="utf-8", errors="replace",
        capture_output=True, timeout=180,
    )
    if check and result.returncode:
        raise RuntimeError(f"Docker {args[0]} exited {result.returncode}: {result.stderr[-800:]}")
    return result


def wait_for(callback, label):
    for _ in range(90):
        result = callback()
        if result.returncode == 0:
            return
        time.sleep(1)
    raise RuntimeError(f"{label} timeout")


def main():
    tag = uuid.uuid4().hex
    password = uuid.uuid4().hex
    owned = []
    context = ROOT / "infrastructure/deploy"
    db_image = run("build", "-q", "-f", str(context / "Dockerfile.postgis"), str(context)).stdout.strip()
    config = ROOT / f".sec00/sec01/clamd-smoke-{tag}.conf"
    config.parent.mkdir(parents=True, exist_ok=True)
    config.write_text(
        "Foreground yes\nTCPSocket 3310\nTCPAddr 127.0.0.1\n"
        "DatabaseDirectory /signatures\n",
        encoding="ascii", newline="\n",
    )

    def start(role, *args):
        name = f"freightos-sec01-{role}-{tag}"
        result = run("run", "-d", "--name", name, "--label", OWNER_LABEL + "=" + tag, *args)
        container = result.stdout.strip()
        if not re.fullmatch(r"[0-9a-f]{64}", container):
            raise RuntimeError("Docker returned an invalid container ID")
        owned.append((container, name))
        return container

    try:
        run("run", "--rm", "--network", "none", "-e", "APP_DOMAIN=localhost",
            "--mount", f"type=bind,src={ROOT / 'infrastructure/deploy/Caddyfile'},dst=/etc/caddy/Caddyfile,readonly",
            "--entrypoint", "caddy", CADDY_IMAGE, "validate", "--config", "/etc/caddy/Caddyfile")
        db = start("db", "--network", "none", "-e", f"POSTGRES_PASSWORD={password}",
                   "-e", "POSTGRES_DB=sec01", db_image)
        wait_for(lambda: run("exec", db, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "sec01", check=False), "PostGIS")
        net = ("--network", f"container:{db}")
        url = f"postgresql://postgres:{password}@127.0.0.1:5432/sec01?schema=public"
        api_env = ("-e", f"DATABASE_URL={url}", "-e", "WEB_ORIGINS=https://localhost",
                   "-e", "DOCUMENT_STORAGE_ROOT=/data/private-documents",
                   "-e", "PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false",
                   "-e", "LIVE_DATA_PRODUCTION_GATE=false", "-e", "LIVE_DATA_SCHEDULER_ENABLED=false")

        run("run", "--rm", *net, *api_env, "freightos-sec01-api:local",
            "node", "apps/api/node_modules/prisma/build/index.js",
            "migrate", "deploy", "--schema", "apps/api/prisma/schema.prisma")

        def sql(database, statement):
            return run("exec", db, "psql", "-U", "postgres", "-d", database,
                       "-XAt", "-v", "ON_ERROR_STOP=1", "-c", statement).stdout.strip()

        assert sql("sec01", "SELECT ST_AsText(ST_Point(1,2)::geography::geometry)") == "POINT(1 2)"
        before = sql("sec01", 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL')
        assert before.isdecimal() and int(before) > 0
        assert sql("sec01", "SELECT postgis_lib_version()").startswith("3.6.")
        sql("sec01", "CREATE TABLE sec01_fixture(amount numeric(20,4)); INSERT INTO sec01_fixture VALUES (1234.5678)")
        run("exec", db, "pg_dump", "-U", "postgres", "-Fc", "-f", "/tmp/sec01.dump", "sec01")
        run("exec", db, "createdb", "-U", "postgres", "-T", "template0", "sec01_restore")
        run("exec", db, "pg_restore", "-U", "postgres", "--exit-on-error", "-d", "sec01_restore", "/tmp/sec01.dump")
        assert sql("sec01_restore", "SELECT amount FROM sec01_fixture") == "1234.5678"
        assert sql("sec01_restore", 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL') == before

        start("clam", *net,
              "--mount", f"type=bind,src={SIGNATURES},dst=/signatures,readonly",
              "--mount", f"type=bind,src={config},dst=/fixture.conf,readonly",
              "--entrypoint", "clamd", CLAM_IMAGE, "--config-file=/fixture.conf")
        api = start("api", *net, *api_env, "-e", "MALWARE_SCANNER_MODE=CLAMAV_DAEMON",
                    "-e", "CLAMD_HOST=127.0.0.1", "freightos-sec01-api:local")
        web = start("web", *net, "freightos-sec01-web:local")

        def check_http(container, port, route):
            return run("exec", container, "wget", "-qO-", f"http://127.0.0.1:{port}{route}", check=False)

        wait_for(lambda: check_http(api, 3001, "/api/v1/ready"), "API readiness")
        assert check_http(api, 3001, "/api/v1/health").returncode == 0
        wait_for(lambda: check_http(web, 3000, "/"), "web home")
        assert check_http(web, 3000, "/legal/terms").returncode == 0
        ping = (
            "const s=require('node:net').connect(3310,'127.0.0.1',()=>s.write('nPING\\n'));"
            "s.setTimeout(1200,()=>s.destroy());s.on('data',b=>{process.exitCode=+(!b.toString().includes('PONG'));s.end()});"
            "s.on('error',()=>{process.exitCode=1});s.on('timeout',()=>{process.exitCode=1});"
        )
        wait_for(lambda: run("exec", api, "node", "-e", ping, check=False), "ClamAV daemon")
        scanner_check = (
            "const {ClamAvDaemonScanner}=require('./apps/api/dist/src/storage-provider');"
            "const scanner=new ClamAvDaemonScanner();"
            "scanner.scan(Buffer.from('SEC01 clean document'),'text/plain').then(result=>{"
            "if(result.scanStatus!=='CLEAN'||result.quarantined) process.exitCode=1;"
            "}).catch(()=>{process.exitCode=1});"
        )
        run("exec", api, "node", "-e", scanner_check)
        print(f"PASS Caddy config, {before} migrations, exact Decimal backup/restore, API/web health, legal page, ClamAV adapter")
    finally:
        for container, name in reversed(owned):
            result = run("inspect", "--type", "container",
                         "--format", '{{.Name}} {{index .Config.Labels "' + OWNER_LABEL + '"}}',
                         container)
            if result.stdout.strip() != f"/{name} {tag}":
                raise RuntimeError("Refused container removal because ownership did not match")
            run("rm", "-fv", container)


if __name__ == "__main__":
    main()
