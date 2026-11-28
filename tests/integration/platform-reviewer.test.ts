import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { decideActionRequest, invokeAction, listPlatformActionRequests } from "@/actions";
import { createAiGateway, runEngineeringAgent } from "@/ai";
import {
  aiUsageSummary,
  changeIncidentStatus,
  createSimulatedIncident,
  getIncident,
  getInvestigationPackage,
  healthSnapshot,
  listIncidents,
  recentAudit,
  recentTransactions,
  recordOperationalEvent,
} from "@/modules/incidents";
import { actorFor, createUser, expectAppError, openTestDatabase } from "./support/fixtures";

const { db, pool } = openTestDatabase(5);
afterAll(() => pool.end());

const admin = async () => actorFor(await createUser(db, { platformRole: "platform_admin" }));
const reviewer = async () => actorFor(await createUser(db, { platformRole: "platform_viewer" }));
const ctx = (actor: Awaited<ReturnType<typeof admin>>) => ({ db, actor, organizationId: null, initiator: "user" as const });

/** A fresh incident with a package and a pending dispatch request, made by an administrator. */
async function scenario() {
  const operator = await admin();
  const recorded = await recordOperationalEvent(db, {
    kind: "http.unhandled_error",
    message: "TypeError: reviewer fixture",
    context: { method: "GET", path: "/api/events", errorName: "TypeError" },
    fingerprintParts: [randomUUID()],
  });
  const incidentId = recorded!.incidentId;
  const pkg = await invokeAction(ctx(operator), "incident.generate_investigation_package", { incidentId });
  const packageId = (pkg as { output: { packageId: string } }).output.packageId;
  await invokeAction(ctx(operator), "incident.dispatch_investigation", { packageId });
  const [request] = await listPlatformActionRequests(db, operator, { incidentId });
  return { operator, incidentId, packageId, request: request! };
}

describe("read-only Control Center reviewer (platform_viewer)", () => {
  it("can read every Control Center view", async () => {
    const { incidentId, packageId } = await scenario();
    const viewer = await reviewer();
    await expect(healthSnapshot(db, viewer)).resolves.toMatchObject({ dbLatencyMs: expect.any(Number) });
    expect((await listIncidents(db, viewer, {})).some((i) => i.id === incidentId)).toBe(true);
    expect((await getIncident(db, viewer, incidentId)).incident.id).toBe(incidentId);
    await expect(recentTransactions(db, viewer)).resolves.toBeDefined();
    await expect(aiUsageSummary(db, viewer)).resolves.toBeDefined();
    await expect(recentAudit(db, viewer)).resolves.toBeDefined();
    expect((await listPlatformActionRequests(db, viewer, { incidentId })).length).toBe(1);
    expect((await getInvestigationPackage(db, packageId)).status).toBe("generated");
  });

  it("cannot change, run, generate, simulate, request or approve anything", async () => {
    const { incidentId, packageId, request } = await scenario();
    const viewer = await reviewer();
    await expectAppError(changeIncidentStatus(db, viewer, incidentId, { status: "investigating" }), "FORBIDDEN");
    await expectAppError(createSimulatedIncident(db, viewer, { scenario: "ai-degraded" }, { allowed: true }), "FORBIDDEN");
    const gateway = createAiGateway({ provider: null, pricing: { inputMicroUsdPerMTok: 1, outputMicroUsdPerMTok: 1 }, monthlyBudgetMicroUsd: 0, runTimeoutMs: 1000 });
    await expectAppError(runEngineeringAgent({ db, gateway }, viewer, incidentId), "FORBIDDEN");
    for (const [actionId, input] of [
      ["incident.read_report", { incidentId }],
      ["incident.generate_investigation_package", { incidentId }],
      ["incident.dispatch_investigation", { packageId }],
    ] as const) {
      await expectAppError(invokeAction(ctx(viewer), actionId, input), "FORBIDDEN");
    }
    await expectAppError(
      decideActionRequest(db, viewer, request.id, { decision: "approve", paramsHash: request.paramsHash }, { platformOnly: true }),
      "FORBIDDEN",
    );
    const [after] = await listPlatformActionRequests(db, viewer, { incidentId });
    expect(after!.status).toBe("pending_approval");
  });

  it("attendees still see nothing", async () => {
    const attendee = actorFor(await createUser(db));
    await expectAppError(healthSnapshot(db, attendee), "FORBIDDEN");
    await expectAppError(listIncidents(db, attendee, {}), "FORBIDDEN");
    await expectAppError(listPlatformActionRequests(db, attendee), "FORBIDDEN");
  });
});
