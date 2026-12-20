import argparse
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import NamedTemporaryFile

import psycopg

from . import db


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m kratos")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("init-db", help="Kratos şemasını oluştur.")
    collect = commands.add_parser("collect", help="Fransa işletme sicilinden hedefe kadar topla.")
    collect.add_argument("--target", type=int, choices=(50, 1500), default=50)
    refresh = commands.add_parser("refresh", help="En eski sicil kayıtlarını yeniden doğrula.")
    refresh.add_argument("--limit", type=int, choices=range(1, 101), metavar="1–100", default=50)
    html = commands.add_parser("enrich-html", help="Yetkili kurumsal web kaynağıyla zenginleştir.")
    html.add_argument("manifest", type=Path)
    drivers = commands.add_parser("import-consent", help="Birinci taraf sürücü rızalarını içe aktar.")
    drivers.add_argument("csv", type=Path)
    exclude = commands.add_parser("exclude", help="İtirazı veya rıza geri çekme talebini uygula.")
    exclude.add_argument("key")
    commands.add_parser("purge", help="Saklama süresini aşan gözlemleri sil.")
    commands.add_parser("status", help="Kayıt sayısını ve kapsamı göster.")
    export = commands.add_parser("export", help="Yerel CSV ve XLSX oluştur.")
    export.add_argument("--organizations-only", action="store_true")
    args = parser.parse_args(argv)
    try:
        return execute(args)
    except (OSError, ValueError, psycopg.Error) as exc:
        parser.exit(1, f"Kratos işlemi durduruldu. {exc if isinstance(exc, ValueError) else type(exc).__name__}\n")


def execute(args) -> int:
    if args.command == "init-db":
        db.initialize()
        return 0
    if args.command in ("status", "export"):
        records = db.read_rows()
        if args.command == "status":
            counts = {key: sum(row["segment"] == key for row in records)
                      for key in sorted({row["segment"] for row in records})}
            print(json.dumps({"total": len(records), "segments": counts}))
        else:
            if args.organizations_only:
                records = [row for row in records if row["segment"] != "driver"]
            write_exports(records)
        return 0
    with db.writer() as connection:
        if args.command in ("collect", "refresh"):
            from .spider import RegistrySpider, run_spider

            target = getattr(args, "target", 50)
            if args.command == "collect" and target == 1500:
                if sum(db.registry_counts(connection).values()) < 50:
                    raise ValueError("Önce 50 kurumsal kayıt pilotunu tamamlayın.")
            spider = run_spider(
                RegistrySpider, connection=connection, target=target, refresh_limit=getattr(args, "limit", 0),
            )
            counts = db.registry_counts(connection)
            print(json.dumps({
                "registry_total": sum(counts.values()), "segments": counts,
                "examined": spider.read_count, "rejected": spider.rejected,
            }))
            return int(args.command == "collect" and sum(counts.values()) < target)
        if args.command == "enrich-html":
            from .html_source import enrich

            print(json.dumps({"enriched": enrich(connection, args.manifest)}))
        if args.command == "import-consent":
            from .consent import read_consents

            accepted = 0
            for lead in read_consents(args.csv):
                if lead.consent_at >= datetime.now(UTC) - timedelta(days=90):
                    accepted += db.put(connection, lead)
            print(json.dumps({"accepted": accepted}))
        if args.command == "exclude":
            db.exclude(connection, args.key, permanent=True)
        if args.command == "purge":
            print(json.dumps({"purged": db.purge(connection)}))
    return 0


def write_exports(records):
    from .export import as_csv, as_xlsx

    output = Path(__file__).resolve().parents[1] / ".local" / "exports"
    output.mkdir(parents=True, exist_ok=True)
    for extension, exporter in (("csv", as_csv), ("xlsx", as_xlsx)):
        payload = exporter(records)
        with NamedTemporaryFile(dir=output, delete=False) as temp:
            path = Path(temp.name)
            temp.write(payload)
        path.replace(output / f"kratos-prospects.{extension}")
    print(json.dumps({"exported": len(records), "directory": str(output)}))


if __name__ == "__main__":
    raise SystemExit(main())
