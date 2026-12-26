import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Database } from './database';
import { processFieOutbox } from './fie-analytics';

const ADVISORY_LOCK_KEY = 88030001n;

/**
 * Background outbox worker (A03-04/05):
 * - Runs on a safe interval when enabled (disabled in NODE_ENV=test or DISABLE_FIE_WORKER=true)
 * - Uses PostgreSQL advisory lock so concurrent API instances never race
 * - Processes bounded batches with SKIP LOCKED inside processFieOutbox()
 */
@Injectable()
export class FieOutboxWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly db: Database) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test' || process.env.DISABLE_FIE_WORKER === 'true') {
      return;
    }
    this.timer = setInterval(() => {
      void this.tick();
    }, 30_000);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  async tick(): Promise<{ skipped?: boolean; classified?: number; bucketsRefreshed?: number; purged?: number; failed?: number; purgeError?: string | null }> {
    if (this.running) return { skipped: true };
    this.running = true;
    try {
      return await this.db.$transaction(async (tx) => {
        const [lock] = (await tx.$queryRaw`
          SELECT pg_try_advisory_xact_lock(${ADVISORY_LOCK_KEY}) AS acquired
        `) as Array<{ acquired: boolean }>;
        if (!lock?.acquired) return { skipped: true };
        return await processFieOutbox(tx, 200);
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 480) : 'WORKER_TICK_FAILED';
      await this.db.$executeRaw`
        INSERT INTO fie_pipeline_status_v2 (worker_name, last_run_at, last_error, updated_at)
        VALUES ('fie_outbox_v3', now(), ${msg}, now())
        ON CONFLICT (worker_name) DO UPDATE SET last_run_at = now(), last_error = ${msg}, updated_at = now()
      `.catch(() => {});
      return { skipped: true };
    } finally {
      this.running = false;
    }
  }
}
