/**
 * Restores the Sunset Sessions commercial-intelligence scenario so the closed loop can be demonstrated again.
 *
 *   pnpm demo:reset --env-file=.env.neon             dry run: shows what would change, changes nothing
 *   pnpm demo:reset --env-file=.env.neon --confirm   applies it
 *   (omit --env-file for the local Docker database)
 *
 * Safe: refuses APP_ENV=production; touches a remote database only when its env file is named explicitly; deletes
 * nothing. In one transaction the current recommendation is archived (history, hidden from the organizer), the
 * experience the agent created from it is archived (slug freed) and its sales closed; tickets already sold stay
 * valid; orders, payments, approvals and audit records are untouched; an audit record `demo.scenario_reset` is
 * written. A pending publication request for that draft can no longer execute (publication requires a draft).
 * Repeatable: run it before every recording; with nothing to archive it changes nothing but the audit trail.
 * Next: sign in as the Tidal Assembly owner → Organizer → Intelligence → "Run demand analysis".
 */
import { and, eq } from "drizzle-orm";
import { createDatabase } from "../src/infrastructure/db/client";
import { events, inventoryItems } from "../src/infrastructure/db/schema";
import { previewRecommendationScenario, resetRecommendationScenario } from "../src/modules/analytics";
import { assertNonProduction, assertTarget, loadScriptEnv } from "./lib/env";

const scriptEnv = loadScriptEnv();
assertNonProduction("Demo reset");
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required.");
const target = assertTarget("Demo reset", databaseUrl, scriptEnv);
const confirm = process.argv.includes("--confirm");

const { db, pool } = createDatabase(databaseUrl, 2);
try {
  const [event] = await db.select({ id: events.id }).from(events).where(eq(events.slug, "halcyon-shore-2027"));
  if (!event) throw new Error("halcyon-shore-2027 not found: seed first.");
  const [source] = await db
    .select({ id: inventoryItems.id })
    .from(inventoryItems)
    .where(and(eq(inventoryItems.eventId, event.id), eq(inventoryItems.name, "Sunset Sessions · Saturday")));
  if (!source) throw new Error("Sunset Sessions · Saturday not found: seed first.");

  const before = await previewRecommendationScenario(db, source.id);
  if (!confirm) {
    console.log(JSON.stringify({ level: "info", msg: "demo reset DRY RUN (nothing changed)", target, wouldArchive: before, apply: "re-run with --confirm" }, null, 2));
  } else {
    const result = await resetRecommendationScenario(db, source.id);
    const after = await previewRecommendationScenario(db, source.id);
    console.log(
      JSON.stringify(
        { level: "info", msg: "demo scenario reset", target, before, result, after, next: "Organizer → Intelligence → Run demand analysis" },
        null,
        2,
      ),
    );
  }
} finally {
  await pool.end();
}
