import { Empty, Panel, PanelHeader } from "@kiln/ui";
import { CheckpointCard } from "../../../components/checkpoint-card";
import { listPendingCheckpoints } from "../../../lib/queries";

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  const checkpoints = await listPendingCheckpoints();
  return (
    <>
      <h1 className="k-page-title">Approvals</h1>
      <p className="k-page-lede">A build stops here when it needs you. Nothing is spent or published until you answer.</p>
      <Panel style={{ marginTop: "var(--k-space-5)" }}>
        <PanelHeader title="Pending decisions" meta={`${checkpoints.length} waiting`} />
        {checkpoints.length === 0 ? <Empty title="Nothing waiting" body="Brand direction, pricing, spending and publishing decisions appear here." /> : <div className="k-approval-list">{checkpoints.map((checkpoint) => <CheckpointCard key={checkpoint.id} checkpoint={checkpoint} />)}</div>}
      </Panel>
    </>
  );
}
