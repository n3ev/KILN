/** One changed leaf between two versions of an artifact, addressed by its path. */
export interface ArtifactChange {
  readonly path: string;
  readonly before: string | undefined;
  readonly after: string | undefined;
}

const isBranch = (value: unknown): value is Record<string, unknown> | unknown[] => typeof value === "object" && value !== null;

/** Lists with stable ids are matched by id, so inserting one item does not mark every later item as changed. */
function identityOf(value: unknown): string | undefined {
  if (!isBranch(value) || Array.isArray(value)) return undefined;
  for (const key of ["id", "handle", "sku", "key", "slug"]) {
    const candidate = value[key];
    if (typeof candidate === "string" && candidate.length > 0) return candidate;
  }
  return undefined;
}

function entriesOf(value: Record<string, unknown> | unknown[]): Map<string, unknown> {
  if (!Array.isArray(value)) return new Map(Object.entries(value).filter(([, item]) => item !== undefined));
  const ids = value.map(identityOf);
  const stable = ids.every((id) => id !== undefined) && new Set(ids).size === ids.length;
  return new Map(value.map((item, index) => [stable ? ids[index]! : String(index + 1), item]));
}

const print = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value, null, 2) ?? "");

export function diffArtifacts(before: unknown, after: unknown, path: readonly string[] = []): ArtifactChange[] {
  if (isBranch(before) && isBranch(after) && Array.isArray(before) === Array.isArray(after)) {
    const left = entriesOf(before);
    const right = entriesOf(after);
    return [...new Set([...left.keys(), ...right.keys()])].flatMap((key) => {
      const next = [...path, key];
      if (!left.has(key)) return [{ path: next.join(" / "), before: undefined, after: print(right.get(key)) }];
      if (!right.has(key)) return [{ path: next.join(" / "), before: print(left.get(key)), after: undefined }];
      return diffArtifacts(left.get(key), right.get(key), next);
    });
  }
  return Object.is(before, after) || print(before) === print(after) ? [] : [{ path: path.join(" / ") || "content", before: print(before), after: print(after) }];
}
