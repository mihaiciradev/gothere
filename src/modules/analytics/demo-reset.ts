import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database } from "@/infrastructure/db/client";
import { commercialRecommendations, experiences, inventoryItems } from "@/infrastructure/db/schema";
import { recordAudit } from "@/modules/audit";

/**
 * Demonstration reset of one session's commercial-intelligence scenario (operator tooling, never an API). Nothing
 * is deleted: current recommendations are archived (history), experiences created from them are archived with their
 * inventory closed (tickets already sold stay valid; orders, payments, approvals and audit are untouched). The next
 * analysis recreates the open opportunity from the same demand signals.
 */
export async function resetRecommendationScenario(db: Database, sourceInventoryItemId: string) {
  return db.transaction(async (tx) => {
    const current = await tx
      .select()
      .from(commercialRecommendations)
      .where(and(eq(commercialRecommendations.sourceInventoryItemId, sourceInventoryItemId), isNull(commercialRecommendations.archivedAt)))
      .for("update");
    const experienceIds = current.map((r) => r.experienceId).filter((id): id is string => id !== null);
    const archived = experienceIds.length
      ? await tx
          .update(experiences)
          // Frees the slug the next AI draft will use; keeps the row as history.
          .set({ status: "archived", slug: sql`${experiences.slug} || '-archived-' || substr(md5(random()::text), 1, 8)` })
          .where(and(inArray(experiences.id, experienceIds), eq(experiences.origin, "ai_recommendation")))
          .returning({ id: experiences.id })
      : [];
    if (archived.length) {
      await tx.update(inventoryItems).set({ status: "closed" }).where(inArray(inventoryItems.experienceId, archived.map((a) => a.id)));
    }
    if (current.length) {
      await tx.update(commercialRecommendations).set({ archivedAt: new Date() }).where(inArray(commercialRecommendations.id, current.map((r) => r.id)));
    }
    const organizationId = current[0]?.organizationId ?? null;
    await recordAudit(tx, {
      organizationId,
      actorType: "system",
      action: "demo.scenario_reset",
      targetType: "inventory_item",
      targetId: sourceInventoryItemId,
      outcome: "succeeded",
      metadata: { archivedRecommendations: current.length, archivedExperiences: archived.length, previousStatuses: current.map((r) => r.status) },
    });
    return { archivedRecommendations: current.length, archivedExperiences: archived.length, previousStatuses: current.map((r) => r.status) };
  });
}

/** Read-only preview of what `resetRecommendationScenario` would archive (the reset script's dry run). */
export async function previewRecommendationScenario(db: Database, sourceInventoryItemId: string) {
  const current = await db
    .select({ id: commercialRecommendations.id, status: commercialRecommendations.status, experienceId: commercialRecommendations.experienceId })
    .from(commercialRecommendations)
    .where(and(eq(commercialRecommendations.sourceInventoryItemId, sourceInventoryItemId), isNull(commercialRecommendations.archivedAt)));
  const experienceIds = current.map((r) => r.experienceId).filter((id): id is string => id !== null);
  const affected = experienceIds.length
    ? await db.execute<{ title: string; status: string; origin: string; tickets: number; pending_requests: number }>(sql`
        SELECT ex.title, ex.status::text, ex.origin::text,
          (SELECT count(*)::int FROM tickets t JOIN inventory_items ii ON ii.id = t.inventory_item_id WHERE ii.experience_id = ex.id) AS tickets,
          (SELECT count(*)::int FROM action_requests ar WHERE ar.status = 'pending_approval' AND ar.params->>'experienceId' = ex.id::text) AS pending_requests
        FROM experiences ex WHERE ex.id IN (${sql.join(experienceIds.map((id) => sql`${id}::uuid`), sql`, `)})`)
    : { rows: [] };
  const archived = await db
    .select({ id: commercialRecommendations.id })
    .from(commercialRecommendations)
    .where(and(eq(commercialRecommendations.sourceInventoryItemId, sourceInventoryItemId), sql`${commercialRecommendations.archivedAt} IS NOT NULL`));
  return {
    currentRecommendations: current.map((r) => r.status),
    experiences: affected.rows,
    previouslyArchivedRuns: archived.length,
  };
}
