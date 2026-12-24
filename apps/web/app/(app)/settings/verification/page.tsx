import { Badge, Panel, PanelHeader } from "@kiln/ui";
import { formatInstant } from "@kiln/ui/format";
import { rowsOf } from "@kiln/db";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { withSessionAccount } from "../../../../lib/session";

export const dynamic = "force-dynamic";

const VerificationView = z.object({
  account_name: z.string(),
  kyc_status: z.enum(["unverified", "pending", "verified", "rejected"]),
  kyc_verified_at: z.union([z.date(), z.string(), z.number()]).nullable(),
  pending_reviews: z.coerce.number().int().nonnegative(),
  blocked_reviews: z.coerce.number().int().nonnegative(),
});

async function verificationView() {
  return withSessionAccount(async (tx, session) => {
    const row = rowsOf<unknown>(await tx.execute(sql`
      SELECT account.name AS account_name, account.kyc_status::text AS kyc_status,
        account.kyc_verified_at,
        count(review.id) FILTER (WHERE review.status = 'pending') AS pending_reviews,
        count(review.id) FILTER (WHERE review.status = 'blocked') AS blocked_reviews
      FROM accounts account
      LEFT JOIN abuse_reviews review ON review.account_id = account.id
      WHERE account.id = ${session.accountId}
      GROUP BY account.id
    `))[0];
    return VerificationView.parse(row);
  });
}

const statusTone = {
  unverified: "warning",
  pending: "warning",
  verified: "positive",
  rejected: "critical",
} as const;

export default async function Page() {
  const view = await verificationView();
  const publishReady = view.kyc_status === "verified" && view.pending_reviews === 0 && view.blocked_reviews === 0;

  return (
    <>
      <h1 className="k-page-title">Account verification</h1>
      <p className="k-page-lede">
        Before anything goes live, KILN checks who is paying and whether the business is in a restricted
        category. You can keep building while a check is open.
      </p>

      <Panel style={{ marginTop: "var(--k-space-5)" }}>
        <PanelHeader
          title={view.account_name}
          meta="Checked again each time something is about to be published."
          action={<Badge tone={publishReady ? "positive" : "warning"}>{publishReady ? "can publish" : "publishing paused"}</Badge>}
        />
        <div>
          <div className="k-row">
            <span>Identity of the paying account</span>
            <Badge tone={statusTone[view.kyc_status]}>{view.kyc_status}</Badge>
          </div>
          <div className="k-row">
            <span>Restricted category</span>
            <Badge tone={view.pending_reviews > 0 || view.blocked_reviews > 0 ? "warning" : "positive"}>
              {view.blocked_reviews > 0 ? `${view.blocked_reviews} blocked` : view.pending_reviews > 0 ? `${view.pending_reviews} under review` : "nothing to review"}
            </Badge>
          </div>
          {view.kyc_verified_at ? (
            <p className="k-row k-panel-meta">Verified {formatInstant(new Date(view.kyc_verified_at).toISOString())}</p>
          ) : (
            <div className="k-banner k-banner-warning">
              Online identity checks are not connected yet. Until an operator verifies this account by hand,
              nothing can be published live.
            </div>
          )}
        </div>
      </Panel>
    </>
  );
}
