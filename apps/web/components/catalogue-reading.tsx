import { ProductCatalogue } from "@kiln/contracts";
import { formatMicros } from "@kiln/ui";
import { ReadingValue } from "./reading-value";

interface Entry { handle: string; title: string; price: string; margin: number | null; summary?: string; body: string; facts: Array<{ label: string; value: string }> }

const marginOf = (price: number, cost: number | undefined): number | null => (cost === undefined || price === 0 ? null : Math.round((1 - cost / price) * 100));

/** A catalogue reads as a catalogue: the thing, its price, what it leaves, then the copy. */
export function CatalogueReading({ content }: { content: unknown }) {
  const parsed = ProductCatalogue.safeParse(content);
  if (!parsed.success) return <ReadingValue value={content} />;
  const catalogue = parsed.data;
  const money = (micros: number) => formatMicros(micros, catalogue.currency);
  const entries: Entry[] = [
    ...catalogue.products.map((product): Entry => {
      const [variant] = product.variants;
      return {
        handle: product.handle, title: product.title, price: variant ? money(variant.priceMicros) : "No price",
        margin: variant ? marginOf(variant.priceMicros, variant.costMicros) : null,
        summary: product.shortDescription, body: product.description, facts: product.specifications,
      };
    }),
    ...catalogue.services.map((service): Entry => ({
      handle: service.handle, title: service.title, price: `${service.priceModel === "from" ? "From " : ""}${money(service.priceMicros)}`,
      margin: marginOf(service.priceMicros, service.variableCostMicros), body: service.description,
      facts: [{ label: "Length", value: `${service.durationMinutes} minutes` }, ...service.prerequisites.map((value) => {
        const [label, ...rest] = value.split(": ");
        return rest.length > 0 && label ? { label, value: rest.join(": ") } : { label: "Needs", value };
      })],
    })),
    ...catalogue.digitalDeliverables.map((item): Entry => ({
      handle: item.handle, title: item.title, price: item.format.replace(/-/g, " "), margin: null, body: item.updatePolicy,
      facts: item.components.map((component) => ({ label: component.name, value: component.description })),
    })),
  ];
  return (
    <div className="k-catalogue">
      <p className="k-catalogue-notes">{catalogue.merchandisingNotes}</p>
      {entries.map((entry) => (
        <section key={entry.handle}>
          <header><h2>{entry.title}</h2><p><strong>{entry.price}</strong>{entry.margin === null ? null : <span>{entry.margin}% left after direct cost</span>}</p></header>
          {entry.summary ? <p className="k-catalogue-summary">{entry.summary}</p> : null}
          {entry.body.split("\n\n").map((paragraph) => <p key={paragraph.slice(0, 40)}>{paragraph}</p>)}
          {entry.facts.length > 0 ? <dl>{entry.facts.map((fact, index) => <div key={`${fact.label}-${index}`}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl> : null}
        </section>
      ))}
    </div>
  );
}
