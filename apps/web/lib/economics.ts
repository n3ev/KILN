import { weeklyCreditMicros } from "@kiln/billing";
import { asServiceRole, getDb, rowsOf } from "@kiln/db";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { requireOperatorSession } from "./session";

/** Postgres returns sums and counts as strings. Money stays in integer micros. */
const Whole = z.union([z.number(), z.string(), z.bigint()]).transform(Number).pipe(z.number().int().safe());
const Micros = Whole;

const AccountRow = z.object({
  id: z.string().uuid(),
  name: z.string(),
  status: z.string(),
  plan: z.string().nullable(),
  entitlements: z.unknown(),
  revenue: Micros,
  cost: Micros,
});
const RunRow = z.object({
  id: z.string().uuid(),
  venture: z.string(),
  account: z.string(),
  status: z.string(),
  model: Micros,
  image: Micros,
  tool: Micros,
  external: Micros,
});
const ArchetypeRow = z.object({ archetype: z.string(), ventures: Whole, cost: Micros });
const CohortRow = z.object({ month: z.string(), signups: Whole, subscribed: Whole, paying: Whole, revenue: Micros });
const DriftRow = z.object({ subscription: z.string(), problem: z.string(), here: z.string().nullable(), stripe: z.string().nullable() });

export type AccountEconomics = Omit<z.infer<typeof AccountRow>, "entitlements"> & {
  readonly margin: number;
  /** Share of a week's plan credits used in the last seven days; can pass 1 with top-ups. */
  readonly creditShare: number | undefined;
};

export interface OperatorEconomics {
  readonly accounts: readonly AccountEconomics[];
  readonly expensiveRuns: readonly z.infer<typeof RunRow>[];
  readonly archetypes: readonly z.infer<typeof ArchetypeRow>[];
  readonly cohorts: readonly z.infer<typeof CohortRow>[];
  readonly drift: readonly z.infer<typeof DriftRow>[];
}

/**
 * What KILN earns and spends, across every account.
 *
 * This is the one page that reads past tenant isolation, so it checks for an
 * operator itself instead of trusting the layout around it. External spend is
 * shown per run but left out of margin, because the customer pays for it.
 */
export async function operatorEconomics(): Promise<OperatorEconomics> {
  await requireOperatorSession();
  return asServiceRole(await getDb(), async (tx) => {
    const read = async <T>(row: z.ZodType<T, z.ZodTypeDef, unknown>, statement: ReturnType<typeof sql>) =>
      rowsOf<unknown>(await tx.execute(statement)).map((value) => row.parse(value));

    const accounts = await read(AccountRow, sql`
      SELECT * FROM (
      SELECT account.id, account.name, account.status::text AS status, plan.name AS plan, plan.entitlements,
        CASE WHEN account.status IN ('active', 'past_due') THEN COALESCE(plan.price_weekly_cents, 0)::bigint * 10000 ELSE 0 END AS revenue,
        COALESCE(spend.cost, 0) AS cost
      FROM accounts AS account
      LEFT JOIN plans AS plan ON plan.id = account.plan_id
      LEFT JOIN (
        SELECT venture.account_id, sum(ledger.amount_micros) AS cost FROM cost_ledger AS ledger
        JOIN runs AS run ON run.id = ledger.run_id
        JOIN ventures AS venture ON venture.id = run.venture_id
        WHERE ledger.category <> 'external' AND ledger.created_at > now() - interval '7 days'
        GROUP BY venture.account_id
      ) AS spend ON spend.account_id = account.id
      WHERE account.plan_id IS NOT NULL OR spend.cost > 0
      ) AS account ORDER BY revenue - cost ASC, name LIMIT 200
    `);
    const expensiveRuns = await read(RunRow, sql`
      SELECT run.id, venture.name AS venture, account.name AS account, run.status::text AS status,
        COALESCE(sum(ledger.amount_micros) FILTER (WHERE ledger.category = 'model'), 0) AS model,
        COALESCE(sum(ledger.amount_micros) FILTER (WHERE ledger.category = 'image'), 0) AS image,
        COALESCE(sum(ledger.amount_micros) FILTER (WHERE ledger.category = 'tool'), 0) AS tool,
        COALESCE(sum(ledger.amount_micros) FILTER (WHERE ledger.category = 'external'), 0) AS external
      FROM cost_ledger AS ledger
      JOIN runs AS run ON run.id = ledger.run_id
      JOIN ventures AS venture ON venture.id = run.venture_id
      JOIN accounts AS account ON account.id = venture.account_id
      GROUP BY run.id, venture.name, account.name
      HAVING sum(ledger.amount_micros) > 0
      ORDER BY sum(ledger.amount_micros) DESC
      LIMIT 10
    `);
    const archetypes = await read(ArchetypeRow, sql`
      SELECT venture.archetype::text AS archetype, count(DISTINCT venture.id) AS ventures,
        COALESCE(sum(ledger.amount_micros), 0) AS cost
      FROM ventures AS venture
      JOIN runs AS run ON run.venture_id = venture.id
      LEFT JOIN cost_ledger AS ledger ON ledger.run_id = run.id AND ledger.category <> 'external'
      WHERE EXISTS (SELECT 1 FROM runs WHERE venture_id = venture.id AND status = 'succeeded')
      GROUP BY venture.archetype ORDER BY venture.archetype
    `);
    const cohorts = await read(CohortRow, sql`
      SELECT to_char(account.created_at, 'YYYY-MM') AS month, count(*) AS signups,
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM subscriptions WHERE account_id = account.id)) AS subscribed,
        count(*) FILTER (WHERE account.status IN ('active', 'past_due') AND plan.id IS NOT NULL) AS paying,
        COALESCE(sum(plan.price_weekly_cents::bigint * 10000) FILTER (WHERE account.status IN ('active', 'past_due')), 0) AS revenue
      FROM accounts AS account LEFT JOIN plans AS plan ON plan.id = account.plan_id
      GROUP BY 1 ORDER BY 1 DESC LIMIT 12
    `);
    const drift = await read(DriftRow, sql`
      SELECT subject_id AS subscription, metadata ->> 'problem' AS problem, metadata ->> 'here' AS here, metadata ->> 'stripe' AS stripe
      FROM audit_log WHERE action = 'billing.drift' AND created_at > now() - interval '25 hours'
      ORDER BY created_at DESC LIMIT 50
    `);

    return {
      accounts: accounts.map(({ entitlements, ...account }) => ({
        ...account,
        margin: account.revenue - account.cost,
        creditShare: account.plan ? account.cost / weeklyCreditMicros({ entitlements }) : undefined,
      })),
      expensiveRuns,
      archetypes,
      cohorts,
      drift,
    };
  });
}
