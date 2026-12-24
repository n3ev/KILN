import { PLAN_CATALOGUE } from "@kiln/billing/plans";
import { formatCents, formatCount } from "@kiln/ui";
import Link from "next/link";
import { BuildReplay } from "./build-replay";
import { replaySteps } from "./replay-steps";

const SUPPORT = { community: "Community", standard: "Standard", priority: "Priority", dedicated: "Dedicated" } as const;
const ROWS: ReadonlyArray<readonly [label: string, read: (rights: (typeof PLAN_CATALOGUE)[number]["entitlements"]) => string]> = [
  ["Businesses running at once", (rights) => String(rights["ventures.max"])],
  ["How far it goes alone", (rights) => (rights["autonomy.max"] === "autonomous" ? "Can run unattended, inside your limits" : "Stops at four decisions")],
  ["Build credits a week", (rights) => formatCount(rights["credits.weekly"])],
  ["Model tier", (rights) => (rights["model.tier.max"] === "deep" ? "Deep" : "Standard")],
  ["Support", (rights) => SUPPORT[rights["support.tier"]]],
  ["Handing it all over to you", (rights) => (rights["handover.included"] ? "Included" : "For a fee")],
];

const DEMOS = [
  ["Ember & Ash", "Stoneware incense holders", "A Shopify store with sourcing, landed cost and shipping."],
  ["Ledger Kit", "Notion templates for freelance designers", "A download, checkout and delivery. No stock."],
  ["Cogwright", "Mobile bicycle repair in Leeds", "A bookable service, priced in pounds, with one broken connection on show."],
] as const;

/**
 * The marketing page. One claim, then the build itself, then the price and the
 * limits in plain sight. Everything shown is labelled demonstration content:
 * there are no customers yet, so the page does not imply any.
 */
export default function MarketingPage() {
  return (
    <main className="k-site">
      <header className="k-site-bar">
        <span className="k-brand-mark">KILN</span>
        <nav aria-label="Site"><a href="#pricing">Pricing</a><a href="#limits">Limits</a><Link href="/ventures">Demo workshop</Link></nav>
      </header>

      <section className="k-site-hero">
        <h1>You describe the business. KILN builds and runs it.</h1>
        <div>
          <p>Sourcing, storefront, brand, copy, compliance and launch, from one sentence. Then it reads the numbers every morning and tells you the one thing worth doing.</p>
          <Link href="/intake" className="k-btn k-btn-primary k-btn-md">Start a build</Link>
        </div>
      </section>

      <section aria-labelledby="replay-title" className="k-site-replay">
        <header><h2 id="replay-title">What one sentence turns into</h2><p>Ember &amp; Ash is a demonstration, not a customer. Step through what the build produced.</p></header>
        <BuildReplay steps={replaySteps} />
      </section>

      <section className="k-site-section" aria-labelledby="demos-title">
        <h2 id="demos-title">Three finished demonstrations to walk around</h2>
        <div>
          <ul className="k-site-demos">{DEMOS.map(([name, what, shows]) => <li key={name}><strong>{name}</strong><span>{what}</span><p>{shows}</p></li>)}</ul>
          <p className="k-muted">Their orders are simulated. The dashboards, the files and the build logs are the real screens. <Link className="k-text-link" href="/ventures">Open the demo workshop</Link></p>
        </div>
      </section>

      <section className="k-site-section" id="pricing" aria-labelledby="pricing-title">
        <h2 id="pricing-title">Priced by the week, because the work is weekly</h2>
        <div className="k-site-table"><table>
          <thead><tr><td />{PLAN_CATALOGUE.map((plan) => <th scope="col" key={plan.name}>{plan.name}<strong>{formatCents(plan.priceWeeklyCents).replace(/\.00$/, "")}</strong></th>)}</tr></thead>
          <tbody>{ROWS.map(([label, read]) => <tr key={label}><th scope="row">{label}</th>{PLAN_CATALOGUE.map((plan) => <td key={plan.name}>{read(plan.entitlements)}</td>)}</tr>)}</tbody>
        </table></div>
        <p className="k-site-aside">Domains, samples and adverts are never charged to credits. Each one needs your approval against a stated ceiling. When credits run out, the build pauses and asks.</p>
      </section>

      <section className="k-site-section" id="limits" aria-labelledby="limits-title">
        <h2 id="limits-title">What it will not do</h2>
        <div className="k-site-limits">
          <p>It cannot register your company, file your taxes or give legal advice, and it says so when a build reaches that point.</p>
          <p>It will not sell restricted goods. A build that needs them stops before any money is spent.</p>
          <p>It does not promise sales. If the numbers do not work, the validation step is allowed to tell you to stop.</p>
          <p>It publishes nothing without asking, unless you have told it to. The accounts it opens for you are yours to take at any time, from a link that is always on screen. The target is five working days.</p>
        </div>
      </section>
      <footer className="k-site-foot"><span className="k-brand-mark">KILN</span><Link href="/login">Sign in</Link></footer>
    </main>
  );
}
