import { isFixtureFiller } from "@kiln/quality/filler";
import { formatMicros } from "@kiln/ui";
import { sentenceCase } from "../lib/labels";

export function containsFiller(value: unknown): boolean {
  if (typeof value === "string") return isFixtureFiller(value);
  return typeof value === "object" && value !== null && Object.values(value).some(containsFiller);
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function Text({ value }: { value: string }) {
  if (ISO_INSTANT.test(value) && !Number.isNaN(Date.parse(value))) {
    return <time dateTime={value}>{new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time>;
  }
  if (/^https?:\/\//.test(value)) return <p className="k-reading-url">{value}</p>;
  return <p data-filler={isFixtureFiller(value) || undefined}>{value}</p>;
}

/** Any contract-valid value as something a person can read. `currency` is inherited from the nearest object that names one. */
export function ReadingValue({ value, name = "", currency, depth = 0 }: { value: unknown; name?: string; currency?: string; depth?: number }) {
  if (value === null || value === undefined) return <span className="k-reading-empty">Not supplied</span>;
  if (typeof value === "string") return <Text value={value} />;
  if (typeof value === "number") return <span className="k-reading-number">{name.endsWith("Micros") ? formatMicros(value, currency) : value.toLocaleString("en-GB")}</span>;
  if (typeof value === "boolean") return <span>{value ? "Yes" : "No"}</span>;
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="k-reading-empty">None</span>;
    return <ul className="k-reading-list" data-simple={value.every((item) => typeof item !== "object")}>{value.map((item, index) => <li key={index}><ReadingValue value={item} name={name} currency={currency} depth={depth + 1} /></li>)}</ul>;
  }
  if (typeof value === "object") {
    const fields = value as Record<string, unknown>;
    const nearest = typeof fields["currency"] === "string" ? fields["currency"] : currency;
    return (
      <dl className="k-reading-fields" data-depth={Math.min(depth, 3)}>
        {Object.entries(fields).map(([key, item]) => (
          <div key={key}><dt>{sentenceCase(key.replace(/Micros$/, ""))}</dt><dd><ReadingValue value={item} name={key} currency={nearest} depth={depth + 1} /></dd></div>
        ))}
      </dl>
    );
  }
  return <span>{String(value)}</span>;
}
