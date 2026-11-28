import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { type Page, type TestInfo, expect, test } from "@playwright/test";
import { db, payViaApi, reserveViaApi, signUp } from "./support";

/**
 * Living ticket (M5) through the real UI, on the seeded Halcyon Shore programme: countdown before the event, the
 * holder's plan, programme clashes, bookable experiences with live availability, guide, and a labelled preview of
 * festival-day behaviour. Also: a reviewer sees the Control Center read-only.
 */
async function audit(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const blocking = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(blocking.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")})`)).toEqual([]);
}

async function shot(page: Page, info: TestInfo, name: string) {
  if (!process.env.CAPTURE) return;
  mkdirSync(process.env.CAPTURE_DIR ?? "docs/reports/m5", { recursive: true });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.CAPTURE_DIR ?? "docs/reports/m5"}/${info.project.name}-${name}.jpg`, fullPage: true, type: "jpeg", quality: 78 });
}

test("living ticket: plan, programme clashes, bookable experiences, guide and a festival-day preview", async ({ page, baseURL }, info) => {
  test.setTimeout(60_000);
  await signUp(page, baseURL!, "Companion E2E");
  const pass = await reserveViaApi(page, baseURL!, "halcyon-shore-2027", "3-Day General Admission");
  await payViaApi(page, baseURL!, pass);
  const talk = await reserveViaApi(page, baseURL!, "halcyon-shore-2027", "Producer Talk");
  await payViaApi(page, baseURL!, talk);

  await page.goto("/tickets");
  await page.getByRole("link", { name: /3-Day General Admission/ }).click();
  await expect(page).toHaveURL(/\/tickets\/[0-9a-f-]{36}$/);

  await expect(page.getByText("Living ticket · before the event")).toBeVisible();
  await expect(page.getByText(/\d+ days to go/)).toBeVisible();
  const plan = page.locator("section[aria-labelledby=my-plan]");
  await expect(plan.getByText("Backstage: From Sketch to Main Stage")).toBeVisible();
  // The producer talk (15:00–16:15) overlaps Lumi Okon on the Reed Stage (14:30–16:00).
  await expect(page.getByText("overlaps your Backstage: From Sketch to Main Stage").first()).toBeVisible();
  await expect(page.locator("section[aria-labelledby=add-experiences]").getByText("Sunset Sessions on the Pier")).toBeVisible();
  await expect(page.getByText("Show this QR code at the Main Gate")).toBeVisible();
  await audit(page);
  await shot(page, info, "living-ticket-before");

  await page.getByRole("link", { name: /^Sat 10 Jul, 14:15$/ }).click();
  await expect(page.getByText("Living ticket · live")).toBeVisible();
  await expect(page.getByText(/^Preview · shown as of/)).toBeVisible();
  await expect(page.getByText(/Next for you: Backstage: From Sketch to Main Stage at Studio Tent, 15:00/)).toBeVisible();
  // 14:15 on Saturday: gates (13:00–14:00) are over, Lumi Okon (14:30) is next on the programme.
  await expect(page.getByText("Next", { exact: true }).first()).toBeVisible();
  await audit(page);
  await shot(page, info, "living-ticket-live");
});

test("a reviewer sees the Control Center read-only", async ({ page, baseURL }, info) => {
  const email = await signUp(page, baseURL!, "Reviewer E2E");
  await db().query("UPDATE users SET platform_role = 'platform_viewer' WHERE email = $1", [email]);

  await page.goto("/control");
  await expect(page.getByRole("heading", { name: "System health" })).toBeVisible();
  await expect(page.getByText(/Read-only reviewer access/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Simulate:/ })).toHaveCount(0);

  await page.goto("/control/incidents");
  const href = await page.locator("a[href^='/control/incidents/']").first().getAttribute("href").catch(() => null);
  if (href) {
    await page.goto(href);
    await expect(page.getByText(/Read-only reviewer access/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Run engineering agent" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Generate package|Approve|Reject|Request external investigation/ })).toHaveCount(0);
  }
  // The API refuses changes regardless of what the UI shows.
  const response = await page.request.post("/api/control/simulations", { headers: { origin: baseURL! }, data: { scenario: "checkout-errors" } });
  expect(response.status()).toBe(403);
  await audit(page);
  await shot(page, info, "control-reviewer");
});
