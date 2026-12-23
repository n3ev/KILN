import { rowsOf } from "@kiln/db";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { requireOperatorSession, withSessionAccount } from "./session";

const Count = z.coerce.number();
const RunCost = z.object({
  id: z.string().uuid(), venture_name: z.string(), playbook_id: z.string(), status: z.string(), sandbox: z.boolean(),
  model: Count, image: Count, tool: Count, external: Count, total: Count,
});
export type RunCost = z.infer<typeof RunCost>;
const Archetype = z.object({ playbook_id: z.string(), completed: Count, average: Count });
const Connection = z.object({ venture_id: z.string(), venture_name: z.string(), provider: z.string(), status: z.string(), last_sync_at: z.union([z.date(), z.string()]).nullable().transform((value) => (value === null ? null : new Date(value).toISOString())) });
const Position = z.object({ plan_name: z.string().nullable(), price_weekly_cents: Count.nullable(), week_cost: Count, credits_granted: Count, credits_spent: Count });
const Failure = z.object({ id: z.string().uuid(), venture_name: z.string(), status: z.string(), current_phase: z.string().nullable() });

export interface ConsoleView {
  position: z.infer<typeof Position>;
  runs: RunCost[];
  archetypes: z.infer<typeof Archetype>[];
  connections: z.infer<typeof Connection>[];
  failures: z.infer<typeof Failure>[];
}

/**
 * Operator economics — CLAUDE.md §14.4, answered from the cost ledger.
 *
 * Scoped to the operator's own account through RLS. A cross-account view needs
 * a staff identity that is distinct from a customer's owner role, and the
 * offline session has none, so this deliberately does not use the service role.
 */
export async function getConsoleView(): Promise<ConsoleView> {
  await requireOperatorSession();
  return withSessionAccount(async (tx, session) => {
    const mine = sql`v.account_id = ${session.accountId}`;
    const rows = async (query: ReturnType<typeof sql>) => rowsOf<unknown>(await tx.execute(query));
    const position = Position.parse((await rows(sql`
      SELECT p.name AS plan_name, p.price_weekly_cents,
        (SELECT COALESCE(sum(c.amount_micros), 0) FROM cost_ledger c JOIN runs r ON r.id = c.run_id JOIN ventures v ON v.id = r.venture_id
          WHERE ${mine} AND c.created_at > now() - interval '7 days') AS week_cost,
        (SELECT COALESCE(sum(delta_micros), 0) FROM credit_ledger WHERE account_id = a.id AND kind = 'grant') AS credits_granted,
        (SELECT COALESCE(-sum(delta_micros), 0) FROM credit_ledger WHERE account_id = a.id AND kind = 'spend') AS credits_spent
      FROM accounts a LEFT JOIN plans p ON p.id = a.plan_id WHERE a.id = ${session.accountId}
    `))[0]);
    const runs = (await rows(sql`
      SELECT r.id, v.name AS venture_name, r.playbook_id, r.status::text AS status, r.sandbox,
        COALESCE(sum(c.amount_micros) FILTER (WHERE c.category = 'model'), 0) AS model,
        COALESCE(sum(c.amount_micros) FILTER (WHERE c.category = 'image'), 0) AS image,
        COALESCE(sum(c.amount_micros) FILTER (WHERE c.category = 'tool'), 0) AS tool,
        COALESCE(sum(c.amount_micros) FILTER (WHERE c.category = 'external'), 0) AS external,
        COALESCE(sum(c.amount_micros), 0) AS total
      FROM runs r JOIN ventures v ON v.id = r.venture_id LEFT JOIN cost_ledger c ON c.run_id = r.id
      WHERE ${mine} GROUP BY r.id, v.name ORDER BY total DESC, r.created_at DESC LIMIT 10
    `)).map((row) => RunCost.parse(row));
    const archetypes = (await rows(sql`
      SELECT costed.playbook_id, count(*) AS completed, avg(costed.total) AS average FROM (
        SELECT r.id, r.playbook_id, sum(c.amount_micros) AS total
        FROM runs r JOIN ventures v ON v.id = r.venture_id JOIN cost_ledger c ON c.run_id = r.id
        WHERE ${mine} AND r.status = 'succeeded' GROUP BY r.id HAVING sum(c.amount_micros) > 0
      ) costed GROUP BY costed.playbook_id ORDER BY average DESC
    `)).map((row) => Archetype.parse(row));
    const connections = (await rows(sql`
      SELECT v.id AS venture_id, v.name AS venture_name, c.provider, c.status::text AS status, c.last_sync_at
      FROM connections c JOIN ventures v ON v.id = c.venture_id WHERE ${mine} AND c.status <> 'healthy' ORDER BY c.last_sync_at ASC
    `)).map((row) => Connection.parse(row));
    const failures = (await rows(sql`
      SELECT r.id, v.name AS venture_name, r.status::text AS status, r.current_phase FROM runs r JOIN ventures v ON v.id = r.venture_id
      WHERE ${mine} AND r.status IN ('failed', 'paused', 'waiting_on_checkpoint') ORDER BY r.created_at DESC LIMIT 20
    `)).map((row) => Failure.parse(row));
    return { position, runs, archetypes, connections, failures };
  });
}
