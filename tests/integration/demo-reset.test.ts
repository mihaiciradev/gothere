import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { decideActionRequest, invokeAction } from "@/actions";
import { actionRequests, auditRecords, commercialRecommendations, experiences, inventoryItems } from "@/infrastructure/db/schema";
import { analyzeDemand, listRecommendations, previewRecommendationScenario, resetRecommendationScenario } from "@/modules/analytics";
import { openTestDatabase } from "./support/fixtures";
import { ctx, soldOutTenant } from "./support/intelligence";

const { db, pool } = openTestDatabase();
afterAll(() => pool.end());

/** Analyse → AI draft → approval → published, as in the demo. */
async function runLoop(t: Awaited<ReturnType<typeof soldOutTenant>>) {
  const [rec] = (await analyzeDemand(db, t.analyst, t.organization.id)).recommendations;
  const draft = await invokeAction(ctx(db, t.manager, t.organization.id, "ai_agent"), "experience.create_draft", { recommendationId: rec!.id });
  const experienceId = (draft as { output: { experienceId: string } }).output.experienceId;
  const publish = await invokeAction(ctx(db, t.manager, t.organization.id, "ai_agent"), "experience.publish", { experienceId });
  if (publish.status !== "pending_approval") throw new Error("expected approval");
  await decideActionRequest(db, t.owner, publish.request.id, { decision: "approve", paramsHash: publish.request.paramsHash }, { organizationId: t.organization.id });
  return { recommendationId: rec!.id, experienceId, requestId: publish.request.id };
}

describe("demo reset (repeatable Sunset Sessions scenario)", () => {
  it("archives the completed loop without deleting anything, and analysis recreates an open opportunity", async () => {
    const t = await soldOutTenant(db, 30);
    const first = await runLoop(t);
    expect((await listRecommendations(db, t.analyst, t.organization.id))[0]).toMatchObject({ id: first.recommendationId, status: "published" });

    const reset = await resetRecommendationScenario(db, t.item.id);
    expect(reset).toEqual({ archivedRecommendations: 1, archivedExperiences: 1, previousStatuses: ["published"] });

    // History is kept: the recommendation row, the experience (archived), its closed inventory and the approval.
    const [archivedRec] = await db.select().from(commercialRecommendations).where(eq(commercialRecommendations.id, first.recommendationId));
    expect(archivedRec!.archivedAt).not.toBeNull();
    expect((await db.select().from(experiences).where(eq(experiences.id, first.experienceId)))[0]!.status).toBe("archived");
    expect((await db.select().from(inventoryItems).where(eq(inventoryItems.experienceId, first.experienceId)))[0]!.status).toBe("closed");
    expect((await db.select().from(actionRequests).where(eq(actionRequests.id, first.requestId)))[0]!.status).toBe("executed");
    expect(await db.select().from(auditRecords).where(eq(auditRecords.action, "demo.scenario_reset"))).not.toHaveLength(0);

    // The organizer no longer sees it; a new analysis opens a fresh opportunity, and the loop runs again.
    expect(await listRecommendations(db, t.analyst, t.organization.id)).toHaveLength(0);
    const again = await runLoop(t);
    expect(again.recommendationId).not.toBe(first.recommendationId);
    expect((await listRecommendations(db, t.analyst, t.organization.id))[0]).toMatchObject({ id: again.recommendationId, status: "published" });
  });

  it("an archived recommendation cannot be acted on", async () => {
    const t = await soldOutTenant(db, 30);
    const [rec] = (await analyzeDemand(db, t.analyst, t.organization.id)).recommendations;
    await resetRecommendationScenario(db, t.item.id);
    const outcome = await invokeAction(ctx(db, t.manager, t.organization.id, "ai_agent"), "experience.create_draft", { recommendationId: rec!.id }).catch((e: unknown) => e);
    expect(outcome).toMatchObject({ code: "NOT_FOUND" });
  });

  it("is repeatable: a second reset with nothing current changes nothing but the audit trail; the preview is read-only", async () => {
    const t = await soldOutTenant(db, 30);
    await runLoop(t);
    const preview = await previewRecommendationScenario(db, t.item.id);
    expect(preview).toMatchObject({ currentRecommendations: ["published"], previouslyArchivedRuns: 0 });
    expect(preview.experiences).toHaveLength(1);
    expect(await previewRecommendationScenario(db, t.item.id)).toEqual(preview); // previewing changed nothing

    await resetRecommendationScenario(db, t.item.id);
    expect(await resetRecommendationScenario(db, t.item.id)).toEqual({ archivedRecommendations: 0, archivedExperiences: 0, previousStatuses: [] });
    expect(await previewRecommendationScenario(db, t.item.id)).toMatchObject({ currentRecommendations: [], experiences: [], previouslyArchivedRuns: 1 });
  });

  it("a publication still waiting for approval cannot execute after a reset", async () => {
    const t = await soldOutTenant(db, 30);
    const [rec] = (await analyzeDemand(db, t.analyst, t.organization.id)).recommendations;
    const draft = await invokeAction(ctx(db, t.manager, t.organization.id, "ai_agent"), "experience.create_draft", { recommendationId: rec!.id });
    const experienceId = (draft as { output: { experienceId: string } }).output.experienceId;
    const publish = await invokeAction(ctx(db, t.manager, t.organization.id, "ai_agent"), "experience.publish", { experienceId });
    if (publish.status !== "pending_approval") throw new Error("expected approval");
    await resetRecommendationScenario(db, t.item.id);

    const decided = await decideActionRequest(db, t.owner, publish.request.id, { decision: "approve", paramsHash: publish.request.paramsHash }, { organizationId: t.organization.id });
    expect(decided).toMatchObject({ status: "failed" });
    expect((await db.select().from(experiences).where(eq(experiences.id, experienceId)))[0]!.status).toBe("archived");
  });
});
