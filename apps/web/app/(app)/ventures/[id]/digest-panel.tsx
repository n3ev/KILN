import { METRICS, type OperatingDigest } from "@kiln/contracts";
import { Badge, formatCount, formatMicros } from "@kiln/ui";
import { providerName } from "../../../../lib/labels";

/** Three sentences, one proposal, and the numbers that produced both. */
export function DigestPanel({ digest, currency }: { digest: OperatingDigest; currency: string | null }) {
  const proposal = digest.proposals[0];
  const show = (key: keyof typeof METRICS, value: number) =>
    METRICS[key].unit === "micros" ? (currency ? formatMicros(value, currency) : "Currency unavailable") : formatCount(Math.round(value));
  return (
    <div className="k-digest">
      <h2 className="k-digest-title">Operator digest</h2>
      <p className="k-digest-narrative">{digest.narrative}</p>
      {digest.anomalies.length > 0 ? (
        <ul className="k-digest-anomalies">
          {digest.anomalies.map((anomaly) => (
            <li key={`${anomaly.metric}-${anomaly.kind}`}><Badge tone={anomaly.severity === "info" ? "info" : "warning"}>{anomaly.kind.replace(/-/g, " ")}</Badge><span>{METRICS[anomaly.metric].label}: {anomaly.interpretation}</span></li>
          ))}
        </ul>
      ) : null}
      {proposal && proposal.kind !== "no-action" ? (
        <div className="k-proposal">
          <h3>{proposal.title}</h3>
          <p>{proposal.reasoning}</p>
          <p className="k-muted">{proposal.expectedEffect.magnitude}. {proposal.reversible ? "This can be undone." : "This cannot be undone."} {proposal.requiresApproval ? "KILN will not do it without your approval." : ""}</p>
        </div>
      ) : null}
      <details className="k-digest-readings">
        <summary>The numbers behind this</summary>
        <div className="k-table-viewport"><table className="k-table">
          <thead><tr><th scope="col">Reading</th><th scope="col">30 days</th><th scope="col">30 days before</th><th scope="col">Source</th></tr></thead>
          <tbody>{digest.readings.map((reading) => (
            <tr key={reading.key}><td>{METRICS[reading.key].label}</td><td className="k-num">{show(reading.key, reading.value)}</td><td className="k-num">{reading.previousValue === undefined ? "None" : show(reading.key, reading.previousValue)}</td><td>{providerName(reading.provider)}</td></tr>
          ))}</tbody>
        </table></div>
      </details>
    </div>
  );
}
