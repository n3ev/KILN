import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";

vi.stubEnv("DATABASE_URL", "");
vi.stubEnv("KILN_PGDATA", join(mkdtempSync(join(tmpdir(), "kiln-client-")), "pgdata"));

const first = await import("../client.js");
afterAll(async () => {
  await first.closeDb();
  vi.unstubAllEnvs();
});

it("opens one database for simultaneous callers and for a reloaded module", async () => {
  const [a, b] = await Promise.all([first.getDb(), first.getDb()]);
  expect(b).toBe(a);
  vi.resetModules();
  const reloaded = await import("../client.js");
  expect(reloaded.getDb).not.toBe(first.getDb);
  expect(await reloaded.getDb()).toBe(a);
});
