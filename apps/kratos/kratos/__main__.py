import argparse
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import NamedTemporaryFile

import psycopg

from . import db
from .registry import read_published, read_reviewed, unique


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m kratos")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("init-db", help="Kratos şemasını oluştur.")
    collect = commands.add_parser("collect", help="Kaynağı doğrulanan Türkiye adaylarını topla.")
    collect.add_argument("--target", type=int, choices=(20, 1000), default=20)
    sources = collect.add_mutually_exclusive_group(required=True)
    sources.add_argument("--reviewed", type=Path, help="Şirket sayfalarından doğrulanmış yerel JSON.")
    sources.add_argument("--published", type=Path, help="Yayıncının toplu indirmelerinden doğrulanmış yerel JSON.")
    sources.add_argument("--manifest", type=Path, help="Yetkili Türkiye HTML veya API kaynağı.")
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
        if args.command == "collect":
            return collect_records(connection, args)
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


def collect_records(connection, args):
    pilot = args.target == 20
    if pilot and not args.reviewed:
        raise ValueError("İlk 20 kayıt şirketlerin yayımladığı iletişim kanıtlarıyla doğrulanmalıdır.")
    if not pilot and connection.execute("SELECT 1 FROM kratos.pilot WHERE completed").fetchone() is None:
        raise ValueError("Önce 20 benzersiz kurumsal kayıt pilotunu tamamlayın.")
    rejected = 0
    if args.reviewed:
        candidates = read_reviewed(args.reviewed)
    elif args.published:
        candidates, rejected = read_published(args.published)
    else:
        from .html_source import collect

        candidates = collect(connection, args.manifest)
    leads = list(unique(candidates))
    if pilot and not len(leads) == len(candidates) == 20:
        raise ValueError("Pilot tam olarak 20 eşsiz ve doğrulanmış Türkiye adayı içermelidir.")
    written = sum(db.put(connection, lead) for lead in leads)
    counts = db.counts(connection)
    total = sum(counts.values())
    if pilot:
        if written != 20 or total < 20:
            raise ValueError("Pilot kayıtlarının tümü etkin listeye kabul edilmedi.")
        connection.execute("INSERT INTO kratos.pilot (completed) VALUES (true) ON CONFLICT DO NOTHING")
    print(json.dumps({"toplam": total, "hedef": args.target, "kategoriler": counts,
                      "yazılan_gözlem": written, "elenen_geçersiz": rejected,
                      "elenen_yinelenen": len(candidates) - written},
                     ensure_ascii=False))
    return int(total < args.target)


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
