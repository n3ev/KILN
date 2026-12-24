import type { CSSProperties } from "react";
import { demoBuild } from "../../lib/demo-build";
import type { ReplayStep } from "./build-replay";
import { faceWeight } from "@kiln/design-engine";
import "../styles/brand-fonts.css";

const { tokens } = demoBuild;
const { roles } = tokens.palette;
const face = (kind: "display" | "text") => `"${tokens.typePairing[kind].family}", ${tokens.typePairing[kind].fallbacks.join(", ")}`;
/** The shop is drawn with the brand's generated tokens, not with KILN's. */
const shop: CSSProperties = { background: roles.background, color: roles.text, borderColor: roles.border, fontFamily: face("text") };
const [lead] = demoBuild.products;

export const replaySteps: readonly ReplayStep[] = [
  {
    id: "idea", title: "One sentence", by: "You",
    view: <blockquote className="k-replay-quote">{demoBuild.oneLiner}</blockquote>,
  },
  {
    id: "position", title: "A position", by: "Strategist",
    view: (
      <div className="k-replay-prose">
        <p className="k-replay-lead">{demoBuild.strategy.positioning}</p>
        <dl><div><dt>What it gives up</dt><dd>{demoBuild.strategy.tradeoff}</dd></div><div><dt>When to stop</dt><dd>{demoBuild.strategy.abandonIf}</dd></div></dl>
      </div>
    ),
  },
  {
    id: "brand", title: "A brand", by: "Brand director",
    view: (
      <div className="k-replay-shop" style={shop}>
        <p className="k-replay-name" style={{ fontFamily: face("display"), fontWeight: faceWeight(tokens.typePairing, "display") }}>{demoBuild.name}</p>
        <div className="k-replay-ramps">{tokens.palette.ramps.map((ramp) => <div key={ramp.name}>{ramp.stops.map((stop) => <i key={stop.step} style={{ background: stop.hex }} />)}</div>)}</div>
        <div className="k-replay-voice"><p>{demoBuild.voice.writes[0]}</p><p style={{ color: roles.textMuted }}><s>{demoBuild.voice.neverWrites[0]}</s></p></div>
      </div>
    ),
  },
  {
    id: "rejected", title: "A draft, sent back", by: "Critic",
    view: (
      <div className="k-replay-prose">
        <dl>
          <div><dt>First draft</dt><dd><s>{demoBuild.rejection.draft}</s></dd></div>
          <div className="k-replay-verdict"><dt>The critic, a separate agent that can reject but never rewrite</dt><dd>{demoBuild.rejection.summary}</dd></div>
          <div><dt>Second draft</dt><dd>{demoBuild.rejection.rewrite}</dd></div>
        </dl>
      </div>
    ),
  },
  {
    id: "range", title: "A range with margins", by: "Product architect",
    view: (
      <table className="k-replay-range"><thead><tr><th scope="col">Product</th><th scope="col">Price</th><th scope="col">Left after direct cost</th></tr></thead>
        <tbody>{demoBuild.products.map((product) => <tr key={product.title}><td><strong>{product.title}</strong><small>{product.short}</small></td><td>{product.price}</td><td>{product.marginPct}%</td></tr>)}</tbody></table>
    ),
  },
  {
    id: "shop", title: "A product page", by: "Content studio",
    view: lead ? (
      <div className="k-replay-shop" style={shop}>
        <p className="k-replay-product" style={{ fontFamily: face("display"), fontWeight: faceWeight(tokens.typePairing, "display") }}>{lead.title}</p>
        <p>{lead.description.split("\n\n")[0]}</p>
        <dl>{lead.facts.map(([label, value]) => <div key={label} style={{ borderColor: roles.border }}><dt style={{ color: roles.textMuted }}>{label}</dt><dd>{value}</dd></div>)}</dl>
        <span className="k-replay-buy" style={{ background: roles.accent, color: roles.accentText, borderRadius: tokens.edges.radii["md"] }}>Add to basket, {lead.price}</span>
      </div>
    ) : null,
  },
  {
    id: "monday", title: "Every morning after", by: "Operator",
    view: (
      <div className="k-replay-prose">
        <p className="k-replay-lead">{demoBuild.operating.narrative}</p>
        <dl><div><dt>Waiting for your yes</dt><dd>{demoBuild.operating.proposal}</dd></div></dl>
        <p className="k-muted">Written from simulated orders. The sums are the ones your dashboard would use.</p>
      </div>
    ),
  },
];
