import type { Exchange } from '@freightos/contracts';
import type { Prisma } from '@prisma/client';
import { decimal, money, validSource } from './cpie';

type FxRow = {
  rateDate: Date;
  currencyCode: string;
  quoteCurrency: string;
  unit: number;
  forexBuying: Prisma.Decimal | null;
  forexSelling: Prisma.Decimal | null;
  banknoteBuying: Prisma.Decimal | null;
  banknoteSelling: Prisma.Decimal | null;
  provider: string;
};

export type FxResolution = {
  rate: string;
  date: string;
  source: string;
  pair: string;
  isExactDate: boolean;
};

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

function rowRate(row: FxRow): ReturnType<typeof decimal> | null {
  const chosen = row.forexSelling ?? row.forexBuying ?? row.banknoteSelling ?? row.banknoteBuying;
  if (!chosen || decimal(chosen.toString()).lte(0) || row.unit <= 0) return null;
  return decimal(chosen.toString()).div(row.unit);
}

/**
 * Loads official dated FX rates from FxRateRecord and computes direct + inverse + cross rates
 * strictly within decimal.js precision 38. Never invents rates.
 */
export class FinanceFxResolver {
  private readonly rowsByDate = new Map<string, FxRow[]>();
  private readonly sortedDates: string[] = [];

  constructor(rows: readonly FxRow[]) {
    for (const row of rows) {
      const day = isoDay(row.rateDate);
      const list = this.rowsByDate.get(day) ?? [];
      list.push(row);
      this.rowsByDate.set(day, list);
    }
    this.sortedDates = [...this.rowsByDate.keys()].sort();
  }

  static async load(
    db: Pick<Prisma.TransactionClient, 'fxRateRecord'>,
    fromDate?: string,
    toDate?: string,
  ): Promise<FinanceFxResolver> {
    const where: Prisma.FxRateRecordWhereInput = {};
    if (fromDate || toDate) {
      const start = fromDate ? new Date(`${fromDate}T00:00:00Z`) : undefined;
      if (start) start.setUTCDate(start.getUTCDate() - 10); // weekend/holiday lookback
      where.rateDate = {
        ...(start ? { gte: start } : {}),
        ...(toDate ? { lte: new Date(`${toDate}T00:00:00Z`) } : {}),
      };
    }
    const rows = await db.fxRateRecord.findMany({
      where,
      orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
      select: {
        rateDate: true,
        currencyCode: true,
        quoteCurrency: true,
        unit: true,
        forexBuying: true,
        forexSelling: true,
        banknoteBuying: true,
        banknoteSelling: true,
        provider: true,
      },
    });
    return new FinanceFxResolver(rows);
  }

  private findClosestDate(targetDay: string, maxLookbackDays = 7): string | null {
    if (this.rowsByDate.has(targetDay)) return targetDay;
    const targetMs = Date.parse(`${targetDay}T00:00:00Z`);
    for (let i = this.sortedDates.length - 1; i >= 0; i--) {
      const candidate = this.sortedDates[i];
      if (candidate > targetDay) continue;
      const diffDays = (targetMs - Date.parse(`${candidate}T00:00:00Z`)) / 86_400_000;
      if (diffDays >= 0 && diffDays <= maxLookbackDays) return candidate;
      if (diffDays > maxLookbackDays) break;
    }
    return null;
  }

  private rateToQuote(currency: string, quote: string, dayRows: readonly FxRow[]): ReturnType<typeof decimal> | null {
    if (currency === quote) return decimal(1);
    const direct = dayRows.find(r => r.currencyCode === currency && r.quoteCurrency === quote);
    if (direct) return rowRate(direct);
    return null;
  }

  resolve(from: string, to: string, targetDay: string, maxLookbackDays = 7): FxResolution | null {
    const src = from.toUpperCase();
    const dst = to.toUpperCase();
    if (src === dst) {
      return { rate: '1', date: targetDay, source: 'IDENTITY', pair: `${src}/${dst}`, isExactDate: true };
    }
    const pickedDay = this.findClosestDate(targetDay, maxLookbackDays);
    if (!pickedDay) return null;
    const dayRows = this.rowsByDate.get(pickedDay) ?? [];
    const provider = dayRows[0]?.provider ?? 'TCMB_FX';

    // Direct pair
    const direct = this.rateToQuote(src, dst, dayRows);
    if (direct) {
      return { rate: direct.toFixed(8), date: pickedDay, source: provider, pair: `${src}/${dst}`, isExactDate: pickedDay === targetDay };
    }
    // Inverse pair
    const inverse = this.rateToQuote(dst, src, dayRows);
    if (inverse && inverse.gt(0)) {
      return { rate: decimal(1).div(inverse).toFixed(8), date: pickedDay, source: provider, pair: `${src}/${dst}`, isExactDate: pickedDay === targetDay };
    }
    // Cross via common quote currency (e.g. TRY from TCMB_FX)
    const quotes = new Set(dayRows.map(r => r.quoteCurrency));
    for (const q of quotes) {
      const fromQ = this.rateToQuote(src, q, dayRows);
      const toQ = this.rateToQuote(dst, q, dayRows);
      if (fromQ && toQ && toQ.gt(0)) {
        return {
          rate: fromQ.div(toQ).toFixed(8),
          date: pickedDay,
          source: provider,
          pair: `${src}/${dst}`,
          isExactDate: pickedDay === targetDay,
        };
      }
    }
    return null;
  }

  convert(
    amount: string | Prisma.Decimal,
    from: string,
    to: string,
    targetDay: string,
    explicitExchange: readonly Exchange[] = [],
  ): { value: ReturnType<typeof decimal>; resolution: FxResolution; usedFallback: boolean } | null {
    const src = from.toUpperCase();
    const dst = to.toUpperCase();
    if (src === dst) {
      return {
        value: decimal(amount.toString()),
        resolution: { rate: '1', date: targetDay, source: 'IDENTITY', pair: `${src}/${dst}`, isExactDate: true },
        usedFallback: false,
      };
    }
    const explicit = explicitExchange.find(
      r => r.from === src && r.to === dst && r.date === targetDay && validSource(r.source, targetDay) && decimal(r.rate).gt(0),
    );
    if (explicit) {
      return {
        value: decimal(amount.toString()).mul(explicit.rate),
        resolution: { rate: explicit.rate, date: explicit.date, source: explicit.source.label, pair: `${src}/${dst}`, isExactDate: true },
        usedFallback: false,
      };
    }
    const resolved = this.resolve(src, dst, targetDay);
    if (!resolved) return null;
    return {
      value: decimal(amount.toString()).mul(resolved.rate),
      resolution: resolved,
      usedFallback: !resolved.isExactDate,
    };
  }

  /**
   * Builds Exchange[] array compatible with @freightos/cpie convert() for explicit dates & pairs.
   */
  toCpieExchanges(pairs: readonly { from: string; to: string; date: string }[]): Exchange[] {
    const out: Exchange[] = [];
    const seen = new Set<string>();
    for (const p of pairs) {
      if (p.from === p.to) continue;
      const key = `${p.from}/${p.to}/${p.date}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const r = this.resolve(p.from, p.to, p.date);
      if (!r) continue;
      if (!['EUR', 'TRY', 'USD', 'GBP'].includes(p.from) || !['EUR', 'TRY', 'USD', 'GBP'].includes(p.to)) continue;
      out.push({
        from: p.from as Exchange['from'],
        to: p.to as Exchange['to'],
        rate: r.rate.replace(/\.?0+$/, ''),
        date: p.date,
        source: { label: `${r.source}:${r.date}`, evidence: r.isExactDate ? 'A' : 'B' },
        kind: 'MANUAL',
      });
    }
    return out;
  }
}

/**
 * Computes realized FX difference strictly when BOTH independent booked FX rate and payment FX rate exist.
 * Formula: paymentAmount * (paymentFxRate - bookedFxRate) in invoice currency.
 * Returns null if bookedFxRate or paymentFxRate is missing or currencies do not align.
 */
export function computeRealizedFxDifference(params: {
  invoiceCurrency: string;
  bookedCurrency: string | null;
  bookedFxRate: string | Prisma.Decimal | null;
  paymentCurrency: string;
  paymentAmount: string | Prisma.Decimal;
  paymentFxRate: string | Prisma.Decimal | null;
}): string | null {
  if (!params.bookedFxRate || !params.paymentFxRate) return null;
  if (params.paymentCurrency === params.invoiceCurrency) return null;
  if (params.bookedCurrency && params.bookedCurrency !== params.paymentCurrency) return null;
  const booked = decimal(params.bookedFxRate.toString());
  const paid = decimal(params.paymentFxRate.toString());
  if (booked.lte(0) || paid.lte(0)) return null;
  return money(decimal(params.paymentAmount.toString()).mul(paid.sub(booked)));
}
