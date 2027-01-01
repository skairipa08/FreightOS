import { termSchema } from '@freightos/contracts';
import type { Prisma } from '@prisma/client';
import { day } from './billing-policy';

export interface InvoiceProvider {
  issue(input: {
    organizationId: string;
    key: string;
    currency: string;
    amount: number;
  }): Promise<{ reference: string }>;
}
export interface PaymentProvider {
  collect(input: { organizationId: string; key: string; invoice: string }): Promise<{ reference: string }>;
}
// No live provider is registered. Only independently recorded ledger events affect cash.
export async function analytics(tx: Prisma.TransactionClient, currency: string, now = new Date()) {
  const rows = await tx.billingEntry.findMany({
    where: {
      kind: { in: ['carrier', 'shipper', 'infrastructure', 'acquisition', 'partner', 'optionalFee', 'payment'] },
    },
    orderBy: { createdAt: 'asc' },
    select: { organizationId: true, kind: true, createdAt: true, endsAt: true, payload: true },
  });
  const start = new Date(now.getTime() - 30 * day);
  const terms = rows
    .filter((r) => ['carrier', 'shipper'].includes(r.kind))
    .map((r) => ({ ...r, term: termSchema.parse(r.payload) }));
  const currencies = new Set([currency, ...rows.map((r) => String((r.payload as Prisma.JsonObject).currency))]);
  const costs: { currency: string; organizationId: string; amount: number }[] = [];
  const metrics: Record<string, Record<string, number | null>> = {};
  for (const unit of currencies) {
    function snapshot(at: Date) {
      const last = new Map<string, (typeof terms)[number]>();
      for (const r of terms) if (r.createdAt <= at) last.set(r.organizationId + r.kind, r);
      const paying = new Set<string>();
      let monthly = 0;
      for (const r of last.values())
        if (r.term.currency === unit && r.endsAt && r.endsAt > at && r.term.total > 0) {
          paying.add(r.organizationId);
          monthly += r.term.total / (r.term.yearly ? 12 : 1);
        }
      return { paying, monthly };
    }
    const { paying, monthly } = snapshot(now);
    const before = snapshot(start).paying;
    const lost = [...before].filter((id) => !paying.has(id)).length;
    const churn = before.size ? lost / before.size : null;
    const customers = new Set(terms.filter((r) => r.term.currency === unit).map((r) => r.organizationId));
    const converted = new Set(
      terms.filter((r) => r.term.currency === unit && r.term.total > 0).map((r) => r.organizationId),
    );
    const spend = new Map<string, number>();
    let acquisition = 0,
      partner = 0,
      fees = 0,
      cash = 0;
    for (const row of rows) {
      const p = row.payload as Prisma.JsonObject;
      if (p.currency !== unit) continue;
      const amount = Number(p.amount);
      if (row.kind === 'acquisition') acquisition += amount;
      if (row.kind === 'infrastructure' && row.createdAt >= start)
        spend.set(row.organizationId, (spend.get(row.organizationId) ?? 0) + amount);
      if (row.kind === 'partner') partner += amount;
      if (row.kind === 'optionalFee') fees += amount;
      if (row.kind === 'payment') cash += amount;
    }
    for (const [organizationId, amount] of spend) costs.push({ organizationId, currency: unit, amount });
    metrics[unit] = {
      MRR: Math.round(monthly),
      ARR: Math.round(monthly * 12),
      churn: churn === null ? null : churn * 100,
      conversion: customers.size ? (converted.size / customers.size) * 100 : null,
      CAC: converted.size ? Math.round(acquisition / converted.size) : null,
      LTV: churn && paying.size ? Math.round(monthly / paying.size / churn) : null,
      costToServe: [...spend.values()].reduce((a, b) => a + b, 0),
      partner,
      fees,
      cash,
    };
  }
  return { metrics, costs };
}
