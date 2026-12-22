import type { JobQueue } from "@kiln/jobs";
import { logger, type Logger } from "@kiln/observability";
import { JOB_NAMES } from "./jobs.js";

const HOUR_MS = 60 * 60 * 1_000;

/**
 * Queues recurring work. The hour or day is the idempotency key, so any number
 * of workers, restarted at any time, still produce one job per period.
 */
export function startSchedule(queue: JobQueue, signal: AbortSignal, log: Logger = logger): void {
  const tick = () => {
    const now = Date.now();
    const start = (period: number) => new Date(Math.floor(now / period) * period).toISOString();
    Promise.all([
      queue.enqueue(JOB_NAMES.billingMaintain, {}, { idempotencyKey: start(HOUR_MS) }),
      queue.enqueue(JOB_NAMES.billingReconcile, {}, { idempotencyKey: start(24 * HOUR_MS) }),
    ]).catch((error: unknown) => {
      log.error("could not queue scheduled work", { error: error instanceof Error ? error.message : String(error) });
    });
  };
  tick();
  // Ticking more often than hourly means one failed enqueue costs minutes.
  const timer = setInterval(tick, HOUR_MS / 12);
  timer.unref();
  signal.addEventListener("abort", () => clearInterval(timer), { once: true });
}
