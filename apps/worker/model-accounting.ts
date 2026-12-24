import type { BudgetGuard, CostSink } from "@kiln/model-gateway";
import type { RunLedger } from "./run-ledger.js";

/** Lets the model gateway charge a run without knowing about runs. */
export function modelAccounting(ledger: RunLedger): BudgetGuard & CostSink {
  return {
    reserve: (category, estimate, ref) => ledger.reserve(category, estimate, ref),
    settle: async (ref, actual) => void await ledger.settle(ref, actual),
    release: (ref) => ledger.release(ref),
    record: (entry) =>
      ledger.recordCost("model", entry.costMicros, entry.taskId ?? entry.agentId, `${entry.provider}:${entry.model}`),
  };
}
