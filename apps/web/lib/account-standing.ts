import { accountStanding, creditSummary, type CreditSummary, type AccountStanding, type StandingRow } from "@kiln/billing";
import { rowsOf } from "@kiln/db";
import { sql } from "drizzle-orm";
import { withSessionAccount } from "./session";

export async function currentStanding(): Promise<AccountStanding> {
  return withSessionAccount(async (tx, session) => {
    const row = rowsOf<StandingRow>(await tx.execute(sql`
      SELECT status::text AS status, plan_id, payment_failed_at, billing_paused_at, retention_notice_at
      FROM accounts WHERE id = ${session.accountId}
    `))[0];
    return row ? accountStanding(row) : { state: "good" };
  });
}

export async function currentCredits(): Promise<CreditSummary> {
  return withSessionAccount((tx, session) => creditSummary(tx, session.accountId));
}
