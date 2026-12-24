import {
  Body,
  Controller,
  Get,
  Header,
  Module,
  Post,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { buildXlsxBuffer } from './data-portability-helpers';
import { z } from 'zod';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { SchemaPipe, type ApiRequest } from './http';
import { OperationsStore, OperationsStoreModule } from './operations-store';
import { requireTrustAdmin } from './trust-security';
import type { Prisma } from '@prisma/client';

const query = z.strictObject({
  period: z.enum(['day', 'week', 'month', 'year']).default('month'),
  purpose: z.enum(['monitor', 'export']).default('monitor'),
});
const sheetFilter = z.strictObject({
  city: z.string().max(120),
  product: z.string().max(80),
  vehicle: z.string().max(32),
  month: z.union([z.literal(''), z.iso.date()]),
  q: z.string().max(120),
});
const correction = z.strictObject({
  category: z
    .string()
    .trim()
    .regex(/^[\p{L} -]{2,50}$/u),
  product: z.enum([
    'Tahıl',
    'Metal',
    'Tekstil',
    'Yaş meyve ve sebze',
    'Bilinmeyen',
  ]),
});

async function authorize(
  tx: Prisma.TransactionClient,
  req: ApiRequest,
  kind: string,
) {
  await requireTrustAdmin(tx, req);
  const { userId, organizationId } = req.scope!;
  await tx.securityEvent.create({
    data: { actorId: userId, userId, organizationId, kind },
  });
}

export async function flows(
  tx: Prisma.TransactionClient,
  tenant: string,
  period: string,
) {
  return tx.$queryRaw`
 SELECT to_char(date_trunc(${period}, published AT TIME ZONE 'UTC'),'YYYY-MM-DD') AS bucket,
 oc,dc,origin,destination,product,vehicle,mode,currency,
 count(*)::int AS n, count(kg)::int AS known,
 sum(kg)::float8 AS kg, sum(offers)::int AS offers,
 count(accepted)::int AS matched,count(started)::int AS started,count(delivered)::int AS delivered,
 count(cancelled)::int AS cancelled,
 CASE WHEN count(price)>=5 THEN round(avg(price),2)::text END AS rate,
 CASE WHEN count(accepted)>=5 THEN round(avg(extract(epoch FROM accepted-published))/60)::int END AS minutes
 FROM fie_features_v1 WHERE tenant=${tenant}::uuid
 AND published>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' - interval '35 months'
 AND published<=now()
 GROUP BY 1,2,3,4,5,6,7,8,9 HAVING count(*)>=5
 ORDER BY bucket DESC,n DESC,oc,dc,origin,destination,product,vehicle,mode,currency LIMIT 2001` as Promise<
    Array<Record<string, unknown>>
  >;
}
@Controller('admin')
export class CommandController {
  constructor(private readonly store: OperationsStore) {}
  @Post('workbook')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  async workbook(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(sheetFilter)) filter: z.infer<typeof sheetFilter>,
  ) {
    const cells = await this.store.write(req, 'team', async (tx, id) => {
      await authorize(tx, req, 'ADMIN_WORKBOOK');
      return flows(tx, id, 'month');
    });
    const rows = cells
      .slice(0, 2000)
      .filter(
        (r) =>
          (!filter.city ||
            r.origin === filter.city ||
            r.destination === filter.city) &&
          (!filter.product || r.product === filter.product) &&
          (!filter.vehicle || r.vehicle === filter.vehicle) &&
          (!filter.month || r.bucket === filter.month) &&
          [r.origin, r.destination, r.product, r.vehicle, r.mode, r.oc, r.dc]
            .join(' ')
            .toLocaleLowerCase('tr')
            .includes(filter.q.trim().toLocaleLowerCase('tr')),
      );
    const headers = [
      'bucket',
      'oc',
      'origin',
      'dc',
      'destination',
      'product',
      'vehicle',
      'mode',
      'currency',
      'n',
      'known',
      'kg',
      'offers',
      'matched',
      'started',
      'delivered',
      'cancelled',
      'rate',
      'minutes',
    ];
    const buffer = await buildXlsxBuffer(
      'FreightOS FIE v1',
      headers.map((key) => ({ key, header: key })),
      rows,
    );
    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: 'attachment; filename="freightos-fie-v1.xlsx"',
    });
  }
  @Post('dictionary')
  @OrganizationAccess('team')
  review(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(correction)) input: z.infer<typeof correction>,
  ) {
    return this.store.write(req, 'team', async (tx, id) => {
      await authorize(tx, req, 'ADMIN_DICTIONARY_REVIEW');
      await tx.$executeRaw`INSERT INTO fie_dictionary_v1(tenant,term,product) VALUES(${id}::uuid,${input.category.toLocaleLowerCase('tr')},${input.product})
 ON CONFLICT(tenant,term) DO UPDATE SET product=excluded.product,revision=fie_dictionary_v1.revision+1 WHERE fie_dictionary_v1.product<>excluded.product`;
      return { ok: true };
    });
  }
  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  @OrganizationAccess('team')
  overview(
    @Req() req: ApiRequest,
    @Query(new SchemaPipe(query)) input: z.infer<typeof query>,
  ) {
    return this.store.write(req, 'team', async (tx, organizationId) => {
      await authorize(
        tx,
        req,
        input.purpose === 'export' ? 'ADMIN_EXPORT' : 'ADMIN_MONITOR',
      );
      const rows = await flows(tx, organizationId, input.period);
      const dataset = {
        version: 1,
        asOf: new Date(),
        status: 'LIVE',
        truncated: rows.length > 2000,
        rows: rows.slice(0, 2000),
      };
      if (input.purpose === 'export') return dataset;
      const where = { organizationId };
      const listing = { listing: where };
      const finance = await tx.financeEntry.groupBy({
        by: ['kind', 'currency'],
        where: { ...where, reversedAt: null },
        _sum: { amount: true },
      });
      const providers = await tx.routingProviderLog.groupBy({
        by: ['providerId', 'status'],
        where,
        _avg: { latencyMs: true },
        _count: true,
      });
      const events = await tx.securityEvent.findMany({
        where,
        select: { kind: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 12,
      });
      const totals = {
        Üyeler: await tx.organizationMembership.count({ where }),
        Sürücüler: await tx.driver.count({ where }),
        Araçlar: await tx.vehicle.count({ where }),
        İlanlar: await tx.marketplaceListing.count({ where }),
        Teklifler: await tx.freightBid.count({ where: listing }),
        Seferler: await tx.trip.count({ where }),
        Teslimler: await tx.trip.count({
          where: { ...where, deliveredAt: { not: null } },
        }),
        İptaller: await tx.marketplaceListing.count({
          where: { ...where, status: 'CANCELLED' },
        }),
        'Açık talepler': await tx.trustRequest.count({
          where: { ...where, status: 'OPEN' },
        }),
        'Doğrulama incelemeleri': await tx.verificationReview.count({ where }),
        Mutabakatlar: await tx.financeReconciliation.count({ where }),
        'Eşleştirme istekleri': await tx.matchingRequest.count({ where }),
      };
      const fleet = await tx.vehicle.groupBy({
        by: ['type', 'status'],
        where: { ...where, archivedAt: null },
        _count: true,
      });
      const cases = await tx.trustRequest.groupBy({
        by: ['status'],
        where,
        _count: true,
      });
      const costs = await tx.serviceMeterEvent.groupBy({
        by: ['category', 'currency', 'basis'],
        where,
        _sum: { costMinor: true },
        _count: { _all: true, costMinor: true },
      });
      // Compare only the most recent approved snapshot per trip, separately by tax basis.
      const reconciled = await tx.$queryRaw`
        WITH latest AS (
          SELECT DISTINCT ON ("tripId") "estimateId",details
          FROM "FinanceReconciliation" WHERE "organizationId"=${organizationId}::uuid
          ORDER BY "tripId","createdAt" DESC,id DESC
        )
        SELECT e.currency,l.details->>'basis' AS basis,count(*)::int AS n,
          sum(e."totalCost")::text AS estimated,
          sum((l.details->>'cost')::numeric)::text AS actual,
          sum((l.details->>'revenue')::numeric-(l.details->>'cost')::numeric)::text AS profit,
          round(avg(abs(e."totalCost"-(l.details->>'cost')::numeric)),2)::text AS mae
        FROM latest l JOIN "FinancialEstimate" e ON e.id=l."estimateId"
        WHERE e."organizationId"=${organizationId}::uuid AND e."totalCost" IS NOT NULL
          AND l.details->>'cost' IS NOT NULL AND l.details->>'revenue' IS NOT NULL
        GROUP BY 1,2 HAVING count(*)>=5`;
      const gates = {
        liveData: process.env.LIVE_DATA_PRODUCTION_GATE === 'true',
        environment: process.env.NODE_ENV ?? 'development',
      };
      return {
        ...dataset,
        totals,
        events,
        finance,
        providers,
        fleet,
        cases,
        reconciled,
        gates,
        costs: costs.map((c) => ({
          category: c.category,
          currency: c.currency,
          basis: c.basis,
          amount:
            c._count.costMinor === c._count._all
              ? c._sum.costMinor?.toString()
              : null,
        })),
      };
    });
  }
}
@Module({
  imports: [AuthorizationModule, OperationsStoreModule],
  controllers: [CommandController],
})
export class CommandModule {}
