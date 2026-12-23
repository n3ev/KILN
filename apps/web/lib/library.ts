import { ArtifactType } from "@kiln/contracts";
import { rowsOf } from "@kiln/db";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getArtifact } from "./queries";
import { withSessionAccount } from "./session";
import type { ArtifactView } from "./view-contracts";

const DateIso = z.union([z.date(), z.string(), z.number()]).transform((value) => new Date(value).toISOString());
const LibraryRow = z.object({
  id: z.string().uuid(), run_id: z.string().uuid(), venture_id: z.string().uuid(), venture_name: z.string(), type: ArtifactType,
  version: z.coerce.number(), status: z.string(), critic_score: z.coerce.number().nullable(), degraded: z.boolean().nullable(), overridden: z.boolean().nullable(), created_at: DateIso,
});
export type LibraryEntry = z.infer<typeof LibraryRow>;

const columns = sql.raw(`
  a.id, a.run_id, v.id AS venture_id, v.name AS venture_name, a.type, a.version, a.status::text AS status, a.created_at,
  (a.quality->>'criticScore')::float AS critic_score, (a.quality->>'degraded')::boolean AS degraded, (a.quality->>'overridden')::boolean AS overridden
`);

/** The newest version of each output from every run on this account. */
export async function listLibrary(filter: { ventureId?: string; type?: ArtifactType }): Promise<LibraryEntry[]> {
  return withSessionAccount(async (tx, session) => rowsOf<unknown>(await tx.execute(sql`
    SELECT * FROM (
      SELECT DISTINCT ON (a.run_id, a.type) ${columns}
      FROM artifacts a JOIN ventures v ON v.id = a.venture_id
      WHERE v.account_id = ${session.accountId}
        ${filter.ventureId ? sql`AND v.id = ${filter.ventureId}` : sql``}
        ${filter.type ? sql`AND a.type = ${filter.type}` : sql``}
      ORDER BY a.run_id, a.type, a.version DESC
    ) latest ORDER BY created_at DESC, type
  `)).map((row) => LibraryRow.parse(row)));
}

export interface ArtifactRecord {
  readonly entry: LibraryEntry;
  readonly artifact: ArtifactView;
  readonly previous: ArtifactView | undefined;
  readonly versions: LibraryEntry[];
}

export async function getArtifactRecord(artifactId: string): Promise<ArtifactRecord | undefined> {
  if (!z.string().uuid().safeParse(artifactId).success) return undefined;
  const versions = await withSessionAccount(async (tx, session) => rowsOf<unknown>(await tx.execute(sql`
    SELECT ${columns} FROM artifacts a JOIN ventures v ON v.id = a.venture_id
    JOIN artifacts chosen ON chosen.run_id = a.run_id AND chosen.type = a.type
    WHERE chosen.id = ${artifactId} AND v.account_id = ${session.accountId}
    ORDER BY a.version DESC
  `)).map((row) => LibraryRow.parse(row)));
  const entry = versions.find(({ id }) => id === artifactId);
  if (!entry) return undefined;
  const older = versions.find(({ version }) => version < entry.version);
  const [artifact, previous] = await Promise.all([
    getArtifact(entry.run_id, entry.id),
    older ? getArtifact(older.run_id, older.id) : undefined,
  ]);
  return artifact ? { entry, artifact, previous, versions } : undefined;
}
