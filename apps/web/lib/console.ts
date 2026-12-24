import { asServiceRole, getDb, rowsOf } from "@kiln/db";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { requireOperatorSession } from "./session";

const Connection = z.object({
  venture_id: z.string(), venture_name: z.string(), account_id: z.string(), account_name: z.string(), provider: z.string(), status: z.string(),
  last_sync_at: z.union([z.date(), z.string()]).nullable().transform((value) => (value === null ? null : new Date(value).toISOString())),
});
const StuckRun = z.object({ id: z.string().uuid(), venture_name: z.string(), account_id: z.string(), account_name: z.string(), status: z.string() });

export interface OperatorIncidents {
  /** The operator's own account. Row-level security hides every other venture page from them. */
  ownAccountId: string;
  connections: z.infer<typeof Connection>[];
  stuckRuns: z.infer<typeof StuckRun>[];
}

/** What needs a person, across every account. Checks for an operator itself, as `operatorEconomics` does. */
export async function operatorIncidents(): Promise<OperatorIncidents> {
  const session = await requireOperatorSession();
  return asServiceRole(await getDb(), async (tx) => {
    const connections = rowsOf<unknown>(await tx.execute(sql`
      SELECT v.id AS venture_id, v.name AS venture_name, a.id AS account_id, a.name AS account_name, c.provider, c.status::text AS status, c.last_sync_at
      FROM connections c JOIN ventures v ON v.id = c.venture_id JOIN accounts a ON a.id = v.account_id
      WHERE c.status <> 'healthy' ORDER BY c.last_sync_at ASC LIMIT 20
    `)).map((row) => Connection.parse(row));
    const stuckRuns = rowsOf<unknown>(await tx.execute(sql`
      SELECT r.id, v.name AS venture_name, a.id AS account_id, a.name AS account_name, r.status::text AS status
      FROM runs r JOIN ventures v ON v.id = r.venture_id JOIN accounts a ON a.id = v.account_id
      WHERE r.status IN ('failed', 'paused', 'waiting_on_checkpoint') ORDER BY r.created_at DESC LIMIT 20
    `)).map((row) => StuckRun.parse(row));
    return { ownAccountId: session.accountId, connections, stuckRuns };
  });
}
