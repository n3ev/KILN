import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { deliverStripeEvent, withDatabase } from "./billing";
import { completedVentures, intakeFixture } from "./fixtures";

/**
 * Whether a worker is executing runs beside the web app.
 *
 * False only when the machine has neither DATABASE_URL nor Docker, because
 * embedded PGlite admits one process and so cannot be shared. playwright.config
 * decides this and scripts/e2e-server.sh starts the worker to match. CI has
 * Docker, so the specs below run there; a developer without either gets a
 * stated skip instead of a failure about a missing service.
 */
const workerRuns = process.env["KILN_E2E_WORKER"] === "1";
const needsWorker = "Needs a worker sharing the database: set DATABASE_URL or start Docker.";

/**
 * The offer answer becomes the venture's name. Specs that each start a build
 * pass a distinct suffix so their ventures are told apart in the sidebar —
 * without it every run in the suite produces an identically named venture and
 * a locator has to guess which one it meant.
 */
const OFFER_ANSWER_INDEX = 2;

async function completeIntake(page: Page, nameSuffix = ""): Promise<void> {
  await page.goto("/intake");
  await page.getByLabel("The business idea").fill(intakeFixture.idea);
  await page.getByRole("button", { name: "Continue" }).click();

  for (const [index, answer] of intakeFixture.answers.entries()) {
    const field = page.locator(".k-intake-answer textarea");
    await expect(field).toBeVisible();
    await field.fill(index === OFFER_ANSWER_INDEX ? `${answer}${nameSuffix}` : answer);
    await page.getByRole("button", { name: "Continue" }).click();
  }

  await expect(page.getByRole("heading", { name: "Build plan" })).toBeVisible();
  await expect(page.getByText("12/12", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start guided build" })).toBeDisabled();
  await page.getByRole("checkbox").check();
  await expect(page.getByRole("button", { name: "Start guided build" })).toBeEnabled();
}

/** Intake through to the Run Theatre, where the worker picks the run up. */
async function startIntakeRun(page: Page, nameSuffix = ""): Promise<string> {
  const ventureName = `${intakeFixture.ventureName}${nameSuffix}`;
  await completeIntake(page, nameSuffix);
  await page.getByRole("button", { name: "Start guided build" }).click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  await expect(page.locator(".k-theatre")).toBeVisible();
  await expect(page.getByRole("heading", { name: ventureName })).toBeVisible();
  return ventureName;
}

interface TheatreSnapshot {
  phaseTitles: string[];
  phaseStatuses: string[];
  events: string[];
  artifacts: string[];
}

/** A click that lands before hydration does nothing, so ask again until the tab says it is selected. */
async function selectTab(page: Page, name: string | RegExp): Promise<void> {
  const tab = page.getByRole("tab", { name });
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 500 });
  }).toPass();
}

/** Everything the theatre derives from the event log, in render order. */
async function theatreSnapshot(page: Page): Promise<TheatreSnapshot> {
  return {
    phaseTitles: await page.locator(".k-phase .k-phase-key").allTextContents(),
    phaseStatuses: await page.locator(".k-phase .k-phase-status").allTextContents(),
    events: await page.locator(".k-event-card").allTextContents(),
    artifacts: await page.locator(".k-artifact-panel .k-artifact-card").allTextContents(),
  };
}

async function signUp(page: Page, app: string, email: string): Promise<void> {
  await page.goto(`${app}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Code").fill("424242");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${app}/ventures`);
}

test("marketing is concrete and routes into the product", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("KILN builds and runs it");
  await expect(page.getByRole("link", { name: "Start a build" })).toHaveAttribute("href", "/intake");
  await expect(page.getByText("What it will not do")).toBeVisible();

  // Nothing here may pass for a customer.
  await expect(page.getByText(/is a demonstration, not a customer/)).toBeVisible();
  await selectTab(page, /A draft, sent back/);
  await expect(page.getByRole("tabpanel")).toContainText("Commercial sharpness 2 of 5");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("tab", { name: /A range with margins/ })).toBeFocused();
  await expect(page.getByRole("tabpanel")).toContainText("Ledge holder");
});

test("the artifact library filters, opens a document and shows what changed between versions", async ({ page }) => {
  await page.goto("/artifacts");
  await page.getByLabel("Venture", { exact: true }).selectOption({ label: "Ember & Ash" });
  await page.getByLabel("Kind", { exact: true }).selectOption("product_catalogue");
  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("link", { name: /Product catalogue/ }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Product catalogue" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ledge holder" })).toBeVisible();
  await selectTab(page, "Changes (1)");
  await expect(page.getByRole("tabpanel")).toContainText("whichever product has the best photography");
  await expect(page.getByRole("tabpanel")).toContainText("Lead with the Ledge");

  await page.getByRole("link", { name: /Version 1/ }).click();
  await expect(page.getByText("Superseded", { exact: true })).toBeVisible();
  expect((await page.goto("/artifacts/00000000-0000-4000-8000-000000000000"))?.status()).toBe(404);
});

test("a lapsed connection is stated on the dashboard and in the console", async ({ page }) => {
  await page.goto("/ventures");
  await page.getByRole("main").getByRole("link", { name: "Cogwright", exact: true }).click();
  await expect(page.getByText("Analytics needs reconnecting.")).toBeVisible();
  await expect(page.getByText("No reading").first()).toBeVisible();
  await page.goto("/console");
  await expect(page.getByRole("heading", { name: "Connections needing attention" })).toBeVisible();
  await expect(page.locator(".k-row").filter({ hasText: "Cogwright, Analytics" })).toContainText("expired");
  await expect(page.locator(".k-panel", { hasText: "Most expensive runs" })).toContainText("Ember & Ash");
});

test("the workshop fits a phone and keeps the chosen theme", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/", "/ventures", "/artifacts", "/console", "/runs", "/intake"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
  }
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: /light/i }).click();
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.dataset["theme"])).toBe("light");
});

test("a new customer signs up, gets an empty account of their own, and signs out", async ({ page, request }) => {
  test.skip(!workerRuns, needsWorker);
  test.setTimeout(120_000);
  const app = "http://127.0.0.1:3102";
  // Playwright only waits for the main server.
  await expect.poll(async () => (await request.get(`${app}/login`).catch(() => undefined))?.status(), { timeout: 90_000 }).toBe(200);

  await page.goto(`${app}/ventures`);
  await expect(page).toHaveURL(`${app}/login`);

  await page.getByLabel("Email").fill("new.customer@example.test");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Code").fill("000000");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("[role=alert].k-decision-stop")).toHaveText("That code is wrong or has expired.");

  await page.getByLabel("Code").fill("424242");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${app}/ventures`);
  await expect(page.getByText("new.customer@example.test").first()).toBeVisible();
  // Same database as the demo account, so any of its ventures here is a leak.
  for (const venture of completedVentures) await expect(page.getByText(venture.name)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Console" })).toHaveCount(0);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(`${app}/login`);
  await page.goto(`${app}/ventures`);
  await expect(page).toHaveURL(`${app}/login`);
});

test("offline identity disclosure leads through intake into a durable queued run", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText(/authentication is bypassed/i)).toBeVisible();

  await startIntakeRun(page, " (queued)");

  // With a worker sharing the database it claims the job within a poll
  // interval, so the run is durable and either still queued or already picked
  // up. Pinning it to `queued` would only assert that nothing runs.
  await expect(page.locator(".k-run-state .k-badge")).toHaveText(
    workerRuns ? /^(queued|running)$/ : /^queued$/,
  );
});

test("intake keeps a half-written brief through a reload and offers finished samples", async ({ page }) => {
  await page.goto("/intake");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("The business idea").fill(intakeFixture.idea);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Your answer").fill(intakeFixture.answers[0]);
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("Question 2 of 12")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Question 2 of 12")).toBeVisible();
  await expect(page.locator(".k-brief-live")).toContainText(intakeFixture.answers[0]);

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Balcony planters" }).click();
  await expect(page.getByRole("heading", { name: "Build plan" })).toBeVisible();
  await expect(page.getByText("A shop for physical products.")).toBeVisible();
});

test("the intake-created run advances through the worker and makes that venture live", async ({ page }) => {
  test.skip(!workerRuns, needsWorker);
  test.setTimeout(420_000);
  const ventureName = await startIntakeRun(page, " (launch)");

  await expect(page.locator(".k-run-state .k-badge")).toHaveText("succeeded", { timeout: 360_000 });
  await expect(page.locator(".k-artifact-panel .k-artifact-card").first()).toBeVisible();

  // Reach the venture through two real navigations rather than clicking. The
  // sidebar is rendered by the layout, which a soft navigation reuses, so it
  // still lists whatever existed when the shell first rendered — and any link
  // that was prefetched while the run was going carries a cached `building`
  // payload. Either would make this spec report on the wrong state.
  await page.goto("/ventures");
  const row = page.locator(".k-row").filter({ hasText: ventureName });
  const ventureHref = await row.getByRole("link", { name: ventureName, exact: true }).getAttribute("href");
  expect(ventureHref).toMatch(/^\/ventures\/[0-9a-f-]{36}$/);
  // Intake writes the venture as `building`; a completed build is the only
  // thing that moves it (apps/worker/run-projector.ts).
  await expect(row).toContainText("live");

  await page.goto(ventureHref as string);
  await expect(page.getByRole("heading", { name: ventureName })).toBeVisible();
  await expect(page.getByText("live", { exact: true })).toBeVisible();
  // It launched seconds ago in the sandbox, so it has sold nothing. The page
  // has to say that rather than show a revenue figure.
  await expect(page.getByText("No trading data yet")).toBeVisible();
  await expect(page.getByText("Revenue yesterday")).toHaveCount(0);

  // The simulated store's address is invented and may belong to a stranger.
  await page.getByRole("link", { name: "See its artifacts" }).click();
  await page.getByRole("link", { name: /Storefront build/ }).click();
  await expect(page.getByText(/This store was simulated/)).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("reloading mid-run reconstructs identical state from the event log", async ({ page }) => {
  test.skip(!workerRuns, needsWorker);
  test.setTimeout(420_000);
  await startIntakeRun(page, " (mid-run)");

  // Mid-run, literally: streaming, with structure and at least one artifact
  // already mounted, and nowhere near a terminal status.
  await expect(page.locator(".k-run-state .k-badge")).toHaveText("running", { timeout: 240_000 });
  await expect(page.locator(".k-artifact-panel .k-artifact-card").first()).toBeVisible({ timeout: 240_000 });
  await expect(page.locator(".k-event-card").nth(8)).toBeVisible({ timeout: 240_000 });

  const before = await theatreSnapshot(page);
  const status = await page.locator(".k-run-state .k-badge").textContent();
  expect(status).not.toContain("succeeded");
  expect(status).not.toContain("failed");

  await page.reload();
  await expect(page.locator(".k-theatre")).toBeVisible();
  await expect(page.locator(".k-event-card").nth(before.events.length - 1)).toBeVisible();
  const after = await theatreSnapshot(page);

  // The log is append-only, so everything that had settled when the snapshot
  // was taken must come back byte-identical at the same position. Four kinds
  // of card are excluded because they were still in flight, which the markup
  // states rather than leaves to guesswork: the final card may still be
  // receiving tokens, a tool card reads "Running" until its outcome event
  // lands, an agent card reads "is working" or "is thinking" until its
  // completion event lands, and an artifact card reads "loading" until its
  // fetch resolves.
  const settled = before.events
    .map((text, index) => ({ text, index }))
    .slice(0, -1)
    .filter(({ text }) => !/Running|loading|is working|is thinking/.test(text));
  expect(settled.length).toBeGreaterThan(5);
  expect(settled.map(({ index }) => after.events[index])).toEqual(settled.map(({ text }) => text));

  // The phase rail and the artifact panel are folds over the same log: the run
  // may have advanced, but it cannot have rewritten what was already there.
  expect(after.phaseTitles.slice(0, before.phaseTitles.length)).toEqual(before.phaseTitles);
  expect(after.artifacts.slice(0, before.artifacts.length)).toEqual(before.artifacts);
  for (const [index, phaseStatus] of before.phaseStatuses.entries()) {
    if (phaseStatus === "succeeded") expect(after.phaseStatuses[index]).toBe("succeeded");
  }
});

test("a customer approves a blocking checkpoint and the decision survives navigation", async ({ page }) => {
  await page.goto("/approvals");
  await expect(page.getByRole("heading", { name: "Approvals" })).toBeVisible();
  await expect(page.getByText("Approve the brand direction")).toBeVisible();
  const approve = page.getByRole("button", { name: /approve selection/i });
  await expect(approve).toBeEnabled();
  await approve.click();
  await expect(page.getByText("Approved and recorded")).toBeVisible();

  await page.goto("/runs");
  const northstar = page.locator(".k-row").filter({ hasText: "Northstar Planters" });
  // The decision is what has to survive, not the status. With a worker
  // attached the approval releases the run, which then advances to the next
  // hard gate; with no worker it stays parked. Both mean the same thing here:
  // the approval was recorded and the run is not terminal.
  await expect(northstar).toContainText(
    workerRuns ? /queued|running|waiting on checkpoint/ : /queued/,
  );
  await page.goto("/approvals");
  await expect(page.getByText("Approve the brand direction")).toHaveCount(0);
});

test("a completed run reconstructs identically and leads to a live venture dashboard", async ({ page }) => {
  await page.goto("/runs");
  await page.getByRole("main").getByRole("link", { name: "Ember & Ash", exact: true }).click();
  await expect(page.locator(".k-theatre")).toBeVisible();
  await expect(page.getByText("succeeded", { exact: true }).first()).toBeVisible();

  const phasesBefore = await page.locator(".k-phase").allTextContents();
  const eventsBefore = await page.locator(".k-event-card").count();
  const artifactsBefore = await page.locator(".k-artifact-card").count();
  expect(phasesBefore.length).toBeGreaterThan(0);
  expect(eventsBefore).toBeGreaterThan(0);
  expect(artifactsBefore).toBeGreaterThan(0);

  await page.reload();
  await expect(page.locator(".k-theatre")).toBeVisible();
  expect(await page.locator(".k-phase").allTextContents()).toEqual(phasesBefore);
  expect(await page.locator(".k-event-card").count()).toBe(eventsBefore);
  expect(await page.locator(".k-artifact-card").count()).toBe(artifactsBefore);

  await page.getByRole("link", { name: "Ember & Ash", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Ember & Ash" })).toBeVisible();
  await expect(page.getByText("live", { exact: true })).toBeVisible();
  await expect(page.getByText("Revenue yesterday")).toBeVisible();
  await expect(page.getByText("Orders, 30 days")).toBeVisible();
});

test("billing checkout remains simulated without external keys", async ({ page }) => {
  await page.goto("/billing");
  await expect(page.getByText("Studio").first()).toBeVisible();
  await expect(page.getByText("active", { exact: true }).first()).toBeVisible();

  const founder = page.locator(".k-panel").filter({ has: page.getByRole("heading", { name: "Founder" }) });
  await founder.getByRole("button", { name: "Choose plan" }).click();
  await expect(page).toHaveURL(/\/billing\?.*mock_checkout=cs_test_/);
});

test("handover remains visible and states its published service target", async ({ page }) => {
  await page.goto("/handover");
  await expect(page.getByRole("heading", { name: "Handover" })).toBeVisible();
  await expect(page.getByText(/always available, never gated/i)).toBeVisible();
  await expect(page.getByText(/five working days/i)).toBeVisible();
  await expect(page.getByRole("link", { name: "Handover" })).toBeVisible();
});

test("design gallery renders the primitive visual baseline", async ({ page }) => {
  await page.goto("/console/design");
  await expect(page.getByRole("heading", { name: "Design gallery" })).toBeVisible();
  await expect(page.getByText("Actions and states")).toBeVisible();
  // Taking the screenshot hides carets with inline styles. Before hydration
  // that is a server/client mismatch, and React's error lands in the baseline.
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveScreenshot("design-gallery.png", { fullPage: true });
});

for (const venture of completedVentures) {
  test(`${venture.archetype} brand artifact has a stable generated preview`, async ({ page }) => {
    await page.goto("/runs");
    await page.getByRole("main").getByRole("link", { name: venture.name, exact: true }).click();
    await page.addStyleTag({
      content: ".k-theatre-chrome,.k-theatre-rail,.k-artifact-panel{position:static!important;max-height:none!important;overflow:visible!important}",
    });
    await page.getByRole("button", { name: /brand system/i }).last().click();

    const preview = page.locator(".k-artifact-preview");
    const brand = preview.locator(".k-brand-reading");
    await expect(brand).toBeVisible();
    await expect(brand.getByText("Chosen direction")).toBeVisible();
    await brand.scrollIntoViewIfNeeded();
    // The brand's own typefaces load on demand, after the preview appears.
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expect(brand).toHaveScreenshot(`brand-preview-${venture.playbook}.png`);
  });
}

test("a customer exports their account, starts a handover, and opens the packet without KILN", async ({ page }, testInfo) => {
  const venture = completedVentures[0];

  await page.goto("/settings/data");
  const [accountExport] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: /download|export/i }).click(),
  ]);
  const exported = JSON.parse(readFileSync(await accountExport.path(), "utf8")) as { data: { ventures: { name: string }[] } };
  expect(exported.data.ventures.map((row) => row.name)).toContain(venture.name);

  const keys = generateKeyPairSync("x25519");
  await page.goto("/handover");
  await page.getByLabel(/public key/i).fill(keys.publicKey.export({ format: "pem", type: "spki" }).toString());
  await page.getByRole("button", { name: /(register|replace) public key/i }).click();
  await expect(page.getByText("Public key registered.")).toBeVisible();

  const panel = page.locator(".k-panel", { hasText: venture.name });
  await panel.getByRole("button", { name: "Start handover" }).click();
  await expect(panel.getByText(/packet assembled and encrypted/i)).toBeVisible();

  const save = async (link: string, name: string): Promise<string> => {
    const [download] = await Promise.all([page.waitForEvent("download"), panel.getByRole("link", { name: link }).click()]);
    const path = testInfo.outputPath(name);
    await download.saveAs(path);
    return path;
  };
  const packet = await save("Download packet", "packet.json");
  const script = await save("kiln-decrypt.mjs", "kiln-decrypt.mjs");
  const keyFile = testInfo.outputPath("private.pem");
  writeFileSync(keyFile, keys.privateKey.export({ format: "pem", type: "pkcs8" }).toString());

  const opened = JSON.parse(execFileSync(process.execPath, [script, packet, keyFile], { encoding: "utf8" })) as {
    exportData: { venture: { name: string }; artifacts: unknown[] };
  };
  expect(opened.exportData.venture.name).toBe(venture.name);
  expect(opened.exportData.artifacts.length).toBeGreaterThan(0);
});

test("the operator console shows what each account pays and costs", async ({ page }) => {
  await page.goto("/console");
  const margins = page.locator(".k-panel", { hasText: "Margin by account" });
  await expect(margins.getByRole("row", { name: /Studio \$1,200/ })).toBeVisible();
  await expect(page.getByText("Sign-ups by month")).toBeVisible();
});

test("card decline enters grace, pauses after seven days, and recovers after payment", async ({ page, request }) => {
  test.skip(!workerRuns, needsWorker);
  test.setTimeout(150_000);
  // Its own account: pausing the shared demo one would break every other spec.
  const app = "http://127.0.0.1:3102";
  const email = "late.payer@example.test";
  await expect.poll(async () => (await request.get(`${app}/login`).catch(() => undefined))?.status(), { timeout: 90_000 }).toBe(200);
  await signUp(page, app, email);

  const { accountId, planId } = await withDatabase(async (sql) => {
    const [account] = await sql<{ id: string }[]>`SELECT account_id AS id FROM users WHERE email = ${email}`;
    const [plan] = await sql<{ id: string }[]>`SELECT id FROM plans WHERE name = 'Founder'`;
    return { accountId: account!.id, planId: plan!.id };
  });
  const customer = `cus_${accountId}`;
  const subscription = `sub_${accountId}`;
  const banner = page.getByRole("main").getByRole("status");
  const showsBilling = async (check: () => Promise<void>) => {
    await expect(async () => {
      await page.goto(`${app}/billing`);
      await check();
    }).toPass({ timeout: 30_000 });
  };
  const createToken = () => page.evaluate(async () =>
    (await fetch("/api/mcp/tokens", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label: "e2e" }) })).status);

  await deliverStripeEvent(request, app, "checkout.session.completed", {
    client_reference_id: accountId, customer, subscription, payment_status: "paid",
    metadata: { kiln_account_id: accountId, kiln_plan_id: planId },
  });
  await showsBilling(async () => {
    await expect(page.getByRole("button", { name: "Current plan" })).toBeVisible({ timeout: 1_000 });
    await expect(banner).toHaveCount(0);
  });

  await deliverStripeEvent(request, app, "invoice.payment_failed", { customer, subscription });
  await showsBilling(() => expect(banner).toContainText("Your last payment failed. Everything keeps working until", { timeout: 1_000 }));
  expect(await createToken()).not.toBe(402);

  // Seven days pass, and the hourly job runs.
  await withDatabase(async (sql) => {
    await sql`UPDATE accounts SET payment_failed_at = now() - interval '7 days' WHERE id = ${accountId}`;
    await sql`INSERT INTO job_queue (name, payload) VALUES ('billing.maintain', '{}'::jsonb)`;
  });
  await showsBilling(() => expect(banner).toContainText("because payment is overdue. Nothing has been deleted.", { timeout: 1_000 }));
  expect(await createToken()).toBe(402);

  await deliverStripeEvent(request, app, "invoice.paid", { customer, subscription });
  await showsBilling(() => expect(banner).toHaveCount(0, { timeout: 1_000 }));
  expect(await createToken()).not.toBe(402);
});
