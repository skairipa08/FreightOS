import { Controller, Get, Module, NotFoundException, Param, Query } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { catalogEntry, catalogItem, catalogPage, catalogQuality, catalogQuery, catalogSourceInput, idSchema, type CatalogItem } from '@freightos/contracts';
import { Prisma, type CatalogEvidence, type PrismaClient } from '@prisma/client';
import type { z } from 'zod';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { Database, DatabaseModule } from './database';
import { SchemaPipe } from './http';
import { Contract } from './openapi';

export const catalogProvenance = { batch: { include: { source: true } } } as const;
type CatalogRow = Prisma.CatalogRecordGetPayload<{ include: typeof catalogProvenance }>;

export function showCatalog(row: CatalogRow): CatalogItem {
  return {
    id: row.id, revision: row.revision, data: catalogEntry.parse(row.payload),
    source: catalogSourceInput.parse(row.batch.source.metadata), importedAt: row.batch.importedAt.toISOString(),
  };
}

export async function catalogReport(db: PrismaClient) {
  const [summary, evidenceCounts, batches, last, missingLicense, missingHashSources, dataset] = await db.$transaction([
    db.$queryRaw<Array<{ manufacturers: number; families: number; variants: number; technical: number; observations: number;
      curves: number; coverage: number | null; motorCoverage: number | null; trailerCoverage: number | null }>>`
      WITH current AS (
        SELECT DISTINCT ON ("key") * FROM "CatalogRecord" ORDER BY "key", "createdAt" DESC, "id" DESC
      )
      SELECT count(DISTINCT manufacturer)::int AS manufacturers,
        count(DISTINCT (manufacturer, family)) FILTER (WHERE family IS NOT NULL)::int AS families,
        count(*) FILTER (WHERE kind = 'VARIANT')::int AS variants,
        count(*) FILTER (WHERE kind = 'VARIANT' AND payload ? 'technical')::int AS technical,
        count(*) FILTER (WHERE kind = 'OBSERVATION')::int AS observations,
        count(*) FILTER (WHERE kind = 'CURVE')::int AS curves,
        (avg(CASE WHEN category = 'TRAILER'
          THEN (CASE WHEN payload->>'trailerKind' IS NOT NULL THEN 1 ELSE 0 END
            + CASE WHEN payload->'technical'->>'curbKg' IS NOT NULL THEN 1 ELSE 0 END
            + CASE WHEN payload->'technical'->>'maxGrossKg' IS NOT NULL THEN 1 ELSE 0 END
            + CASE WHEN payload->'technical'->>'payloadKg' IS NOT NULL THEN 1 ELSE 0 END
            + CASE WHEN payload->'technical'->>'axleCount' IS NOT NULL THEN 1 ELSE 0 END
            + CASE WHEN payload->'technical'->>'pallets' IS NOT NULL THEN 1 ELSE 0 END) / 6.0
          ELSE (CASE WHEN payload->'engine'->>'energy' IS NOT NULL THEN 1 ELSE 0 END
            + CASE WHEN payload->'technical'->>'axleConfiguration' IS NOT NULL THEN 1 ELSE 0 END
            + CASE WHEN payload->'technical'->>'maxGrossKg' IS NOT NULL THEN 1 ELSE 0 END) / 3.0
          END) FILTER (WHERE kind = 'VARIANT'))::float8 AS coverage,
        (avg((CASE WHEN payload->'engine'->>'energy' IS NOT NULL THEN 1 ELSE 0 END
          + CASE WHEN payload->'technical'->>'axleConfiguration' IS NOT NULL THEN 1 ELSE 0 END
          + CASE WHEN payload->'technical'->>'maxGrossKg' IS NOT NULL THEN 1 ELSE 0 END) / 3.0)
          FILTER (WHERE kind = 'VARIANT' AND category <> 'TRAILER'))::float8 AS "motorCoverage",
        (avg((CASE WHEN payload->>'trailerKind' IS NOT NULL THEN 1 ELSE 0 END
          + CASE WHEN payload->'technical'->>'curbKg' IS NOT NULL THEN 1 ELSE 0 END
          + CASE WHEN payload->'technical'->>'maxGrossKg' IS NOT NULL THEN 1 ELSE 0 END
          + CASE WHEN payload->'technical'->>'payloadKg' IS NOT NULL THEN 1 ELSE 0 END
          + CASE WHEN payload->'technical'->>'axleCount' IS NOT NULL THEN 1 ELSE 0 END
          + CASE WHEN payload->'technical'->>'pallets' IS NOT NULL THEN 1 ELSE 0 END) / 6.0)
          FILTER (WHERE kind = 'VARIANT' AND category = 'TRAILER'))::float8 AS "trailerCoverage"
      FROM current WHERE kind = 'VARIANT' OR kind = 'CANDIDATE' OR kind = 'CURVE' OR kind = 'OBSERVATION'
    `,
    db.$queryRaw<Array<{ evidence: CatalogEvidence; count: number }>>`
      SELECT evidence, count(*)::int FROM (
        SELECT evidence FROM "CatalogRecord"
        UNION ALL SELECT evidence FROM "CatalogReviewEvent" WHERE evidence IS NOT NULL
      ) evidence_rows GROUP BY evidence
    `,
    db.catalogImportBatch.aggregate({ _sum: { duplicates: true, quarantined: true } }),
    db.catalogImportBatch.findFirst({ orderBy: [{ importedAt: 'desc' }, { id: 'desc' }], include: { source: true } }),
    db.catalogSource.count({ where: { permission: 'UNCONFIRMED' } }),
    db.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM "CatalogSource"
      WHERE NOT (metadata ? 'referenceHash') OR COALESCE(metadata->>'referenceHash', '') !~ '^[a-f0-9]{64}$'
    `,
    db.$queryRaw<Array<{ version: string | null }>>`
      SELECT left(md5(string_agg(source."sourceKey" || source.revision || batch."fileHash", '|'
        ORDER BY source."sourceKey", source.revision, batch."fileHash")), 12) AS version
      FROM "CatalogImportBatch" batch JOIN "CatalogSource" source ON source.id = batch."sourceId"
      WHERE batch.accepted > 0
    `,
  ], { isolationLevel: 'RepeatableRead' });
  const evidence = { A: 0, B: 0, C: 0, U: 0 };
  for (const { evidence: tier, count } of evidenceCounts) evidence[tier] = count;
  return { ...summary[0], evidence, missingLicense, missingHashSources: missingHashSources[0]?.count ?? 0,
    duplicates: batches._sum.duplicates ?? 0, quarantined: batches._sum.quarantined ?? 0,
    lastImportedAt: last?.importedAt.toISOString() ?? null, version: dataset[0]?.version ?? null };
}

const scoped = { auth: true, scoped: true };

@ApiTags('Araç kataloğu')
@Controller('catalog')
class CatalogController {
  constructor(private readonly db: Database) {}

  @Get()
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: catalogPage, query: catalogQuery })
  async list(@Query(new SchemaPipe(catalogQuery)) query: z.infer<typeof catalogQuery>) {
    const where: Prisma.CatalogRecordWhereInput = {
      kind: query.kind, category: query.category,
      ...(query.search && { OR: ['name', 'manufacturer', 'family'].map(field => ({
        [field]: { contains: query.search, mode: 'insensitive' },
      })) }),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.catalogRecord.findMany({ where, orderBy: [{ name: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit, take: query.limit, include: catalogProvenance }),
      this.db.catalogRecord.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items: rows.map(showCatalog), total };
  }

  @Get('quality')
  @OrganizationAccess('fleet-manage')
  @Contract({ ...scoped, result: catalogQuality })
  quality() { return catalogReport(this.db); }

  @Get(':id')
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: catalogItem, errors: [404] })
  async detail(@Param('id', new SchemaPipe(idSchema)) id: string) {
    const row = await this.db.catalogRecord.findUnique({ where: { id }, include: catalogProvenance });
    if (!row) throw new NotFoundException();
    return showCatalog(row);
  }
}

@Module({ imports: [DatabaseModule, AuthorizationModule], controllers: [CatalogController] })
export class CatalogModule {}
