import type { JobQueue } from "@kiln/jobs";
import { logger, type Logger } from "@kiln/observability";
import { JOB_NAMES } from "./jobs.js";

const HOUR_MS = 60 * 60 * 1_000;

/**
 * Queues hourly work. The hour is the idempotency key, so any number of
 * workers, restarted at any time, still produce one job per hour.
 */
export function startSchedule(queue: JobQueue, signal: AbortSignal, log: Logger = logger): void {
  const tick = () => {
    const hour = new Date(Math.floor(Date.now() / HOUR_MS) * HOUR_MS).toISOString();
    queue.enqueue(JOB_NAMES.billingMaintain, {}, { idempotencyKey: hour }).catch((error: unknown) => {
      log.error("could not queue hourly work", { error: error instanceof Error ? error.message : String(error) });
    });
  };
  tick();
  // Ticking more often than hourly means one failed enqueue costs minutes.
  const timer = setInterval(tick, HOUR_MS / 12);
  timer.unref();
  signal.addEventListener("abort", () => clearInterval(timer), { once: true });
}
