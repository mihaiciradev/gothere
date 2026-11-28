/**
 * Restores the Sunset Sessions commercial-intelligence scenario so the closed loop can be demonstrated again.
 *
 *   pnpm demo:reset                         (local)
 *   pnpm demo:reset --env-file=.env.neon    (deployed demo database)
 *
 * Nothing is deleted (see resetRecommendationScenario): the current recommendation is archived as history, the
 * experience created from it is archived and its inventory closed, tickets already sold stay valid, and an audit
 * record `demo.scenario_reset` is written. Then: Organizer → Intelligence → "Analyse demand" recreates the opportunity.
 */
import { and, eq } from "drizzle-orm";
import { createDatabase } from "../src/infrastructure/db/client";
import { events, inventoryItems } from "../src/infrastructure/db/schema";
import { resetRecommendationScenario } from "../src/modules/analytics";
import { assertNonProduction, assertTarget, loadScriptEnv } from "./lib/env";

const scriptEnv = loadScriptEnv();
assertNonProduction("Demo reset");
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required.");
const target = assertTarget("Demo reset", databaseUrl, scriptEnv);

const { db, pool } = createDatabase(databaseUrl, 2);
try {
  const [event] = await db.select({ id: events.id }).from(events).where(eq(events.slug, "halcyon-shore-2027"));
  if (!event) throw new Error("halcyon-shore-2027 not found: seed first.");
  const [source] = await db
    .select({ id: inventoryItems.id })
    .from(inventoryItems)
    .where(and(eq(inventoryItems.eventId, event.id), eq(inventoryItems.name, "Sunset Sessions · Saturday")));
  if (!source) throw new Error("Sunset Sessions · Saturday not found: seed first.");
  const result = await resetRecommendationScenario(db, source.id);
  console.log(JSON.stringify({ level: "info", msg: "demo scenario reset", target, ...result, next: "Organizer → Intelligence → Analyse demand" }));
} finally {
  await pool.end();
}
