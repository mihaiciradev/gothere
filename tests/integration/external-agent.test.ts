import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { decideActionRequest, invokeAction } from "@/actions";
import { jobHandlers } from "@/composition/runtime";
import { incidentTimeline, investigationPackages, jobs } from "@/infrastructure/db/schema";
import { DISPATCH_INVESTIGATION_JOB, type ExternalAgentPort, externalRunsThisMonth, recordOperationalEvent, syncExternalInvestigations } from "@/modules/incidents";
import { actorFor, createUser, openTestDatabase } from "./support/fixtures";

/**
 * The prepared Cursor integration, end to end, with a FAKE agent port: approval → durable job → launch outside the
 * transaction → status sync. No request ever leaves the process and no credits are spent.
 */
const { db, pool } = openTestDatabase(5);
const EXECUTOR = "cursor-cloud-agent";

function fakeAgent(overrides: Partial<ExternalAgentPort> = {}) {
  const launches: { packageId: string; prompt: string }[] = [];
  const cancels: string[] = [];
  const agent: ExternalAgentPort = {
    executor: EXECUTOR,
    async launch(input) {
      launches.push(input);
      return { agentId: `bc-${input.packageId}`, runId: "run-1", url: "https://cursor.example/agents/1", alreadyExisted: false };
    },
    async runState() {
      return { status: "FINISHED", terminal: true, succeeded: true, prUrl: "https://github.com/example/repo/pull/1", branch: "cursor/fix" };
    },
    async cancelRun(agentId) {
      cancels.push(agentId);
    },
    ...overrides,
  };
  return { agent, launches, cancels };
}

const saved = { ...process.env };
async function enable(extraRuns: number) {
  // Configured as if authorized, but every call goes to the fake port injected below.
  process.env.EXTERNAL_AGENT = "cursor";
  process.env.CURSOR_API_KEY = "fake_key_never_used";
  process.env.CURSOR_REPOSITORY_URL = "https://github.com/example/repo";
  process.env.EXTERNAL_AGENT_MONTHLY_RUN_LIMIT = String((await externalRunsThisMonth(db, EXECUTOR)) + extraRuns);
}
beforeEach(() => {
  process.env = { ...saved };
});
afterEach(() => {
  process.env = { ...saved };
});
afterAll(() => pool.end());

async function approvedDispatch() {
  const operator = actorFor(await createUser(db, { platformRole: "platform_admin" }));
  const recorded = await recordOperationalEvent(db, {
    kind: "http.unhandled_error",
    message: "TypeError: agent fixture",
    context: { method: "POST", path: "/api/reservations", errorName: "TypeError" },
    fingerprintParts: [randomUUID()],
  });
  const ctx = { db, actor: operator, organizationId: null, initiator: "user" as const };
  const pkg = await invokeAction(ctx, "incident.generate_investigation_package", { incidentId: recorded!.incidentId });
  const packageId = (pkg as { output: { packageId: string } }).output.packageId;
  const outcome = await invokeAction(ctx, "incident.dispatch_investigation", { packageId });
  if (outcome.status !== "pending_approval") throw new Error("expected an approval request");
  const decided = await decideActionRequest(db, operator, outcome.request.id, { decision: "approve", paramsHash: outcome.request.paramsHash }, { platformOnly: true });
  return { packageId, incidentId: recorded!.incidentId, decided };
}

/** Runs this package's dispatch job with the fake port, then removes the row so no other suite's worker can claim it. */
async function runDispatchJob(packageId: string, agent: ExternalAgentPort) {
  const [job] = await db.select().from(jobs).where(eq(jobs.dedupeKey, `${DISPATCH_INVESTIGATION_JOB}:${packageId}`));
  expect(job).toBeDefined();
  await jobHandlers(db, "unused-webhook-secret-unused-webhook-secret", agent)[DISPATCH_INVESTIGATION_JOB]!({ packageId }, { db, jobId: job!.id, attempt: 1 });
  return job!;
}

const pkgRow = async (id: string) => (await db.select().from(investigationPackages).where(eq(investigationPackages.id, id)))[0]!;

describe("prepared Cursor Cloud Agent integration (fake port, no credits)", () => {
  it("an approval only queues a job; the job launches once outside the transaction; sync records the pull request", async () => {
    await enable(1);
    const { agent, launches } = fakeAgent();
    const { packageId, incidentId, decided } = await approvedDispatch();
    expect(decided).toMatchObject({ status: "executed" });
    expect(await pkgRow(packageId)).toMatchObject({ status: "dispatch_requested", externalRef: null });

    const job = await runDispatchJob(packageId, agent);
    expect(launches).toHaveLength(1);
    expect(launches[0]!.prompt).toMatch(/open a pull request for human review; never merge/);
    expect(launches[0]!.prompt).toContain("TypeError: agent fixture");
    expect(await pkgRow(packageId)).toMatchObject({ status: "dispatched", executor: EXECUTOR, externalRef: `bc-${packageId}/run-1`, externalStatus: "CREATING" });

    // A retried job never launches a second (paid) run.
    await jobHandlers(db, "unused-webhook-secret-unused-webhook-secret", agent)[DISPATCH_INVESTIGATION_JOB]!({ packageId }, { db, jobId: job.id, attempt: 2 });
    expect(launches).toHaveLength(1);
    await db.delete(jobs).where(eq(jobs.id, job.id));

    await db.update(investigationPackages).set({ externalSyncedAt: sql`now() - interval '5 minutes'` }).where(eq(investigationPackages.id, packageId));
    expect(await syncExternalInvestigations(db, agent)).toBeGreaterThanOrEqual(1);
    expect(await pkgRow(packageId)).toMatchObject({ status: "completed", externalStatus: "FINISHED", externalPrUrl: "https://github.com/example/repo/pull/1" });
    const kinds = (await db.select().from(incidentTimeline).where(eq(incidentTimeline.incidentId, incidentId))).map((t) => t.kind);
    expect(kinds).toEqual(expect.arrayContaining(["investigation_approved", "investigation_dispatched", "investigation_finished"]));
  });

  it("refuses at approval once the monthly run limit is reached; nothing is queued", async () => {
    await enable(0);
    const { packageId, decided } = await approvedDispatch();
    expect(decided).toMatchObject({ status: "failed", error: { code: "PRECONDITION_FAILED", message: expect.stringMatching(/monthly external run limit/) } });
    expect(await pkgRow(packageId)).toMatchObject({ status: "generated" });
    expect(await db.select().from(jobs).where(eq(jobs.dedupeKey, `${DISPATCH_INVESTIGATION_JOB}:${packageId}`))).toHaveLength(0);
  });

  it("a permanent provider refusal marks the package failed without retrying", async () => {
    await enable(1);
    const { agent } = fakeAgent({
      async launch() {
        throw Object.assign(new Error("401"), { permanent: true });
      },
      isPermanentError: (error) => (error as { permanent?: boolean }).permanent === true,
    });
    const { packageId } = await approvedDispatch();
    const job = await runDispatchJob(packageId, agent);
    await db.delete(jobs).where(eq(jobs.id, job.id));
    expect(await pkgRow(packageId)).toMatchObject({ status: "failed", executor: EXECUTOR, externalRef: null, externalStatus: "REFUSED", externalStartedAt: null });
  });

  it("concurrent approved dispatches can never exceed the monthly ceiling", async () => {
    await enable(1);
    const { agent, launches } = fakeAgent();
    const a = await approvedDispatch();
    const b = await approvedDispatch();
    const jobsFor = await Promise.all([a.packageId, b.packageId].map(async (id) => (await db.select().from(jobs).where(eq(jobs.dedupeKey, `${DISPATCH_INVESTIGATION_JOB}:${id}`)))[0]!));
    const handlers = jobHandlers(db, "unused-webhook-secret-unused-webhook-secret", agent);
    await Promise.all(jobsFor.map((job) => handlers[DISPATCH_INVESTIGATION_JOB]!({ packageId: job.payload.packageId }, { db, jobId: job.id, attempt: 1 })));
    for (const job of jobsFor) await db.delete(jobs).where(eq(jobs.id, job.id));

    expect(launches).toHaveLength(1);
    const statuses = [(await pkgRow(a.packageId)).externalStatus, (await pkgRow(b.packageId)).externalStatus].sort();
    expect(statuses).toEqual(["CREATING", "LIMIT_REACHED"]);
  });

  it("cancels a run that is still active after the maximum duration", async () => {
    await enable(1);
    const { agent, cancels } = fakeAgent({
      async runState() {
        return { status: "RUNNING", terminal: false, succeeded: false, prUrl: null, branch: null };
      },
    });
    const { packageId, incidentId } = await approvedDispatch();
    const job = await runDispatchJob(packageId, agent);
    await db.delete(jobs).where(eq(jobs.id, job.id));
    await db.update(investigationPackages).set({ externalSyncedAt: sql`now() - interval '5 minutes'`, externalStartedAt: sql`now() - interval '90 minutes'` }).where(eq(investigationPackages.id, packageId));

    await syncExternalInvestigations(db, agent, { maxRunMinutes: 60 });
    expect(cancels).toEqual([`bc-${packageId}`]);
    expect(await pkgRow(packageId)).toMatchObject({ status: "failed", externalStatus: "CANCELLED_MAX_DURATION" });
    const finished = await db.select().from(incidentTimeline).where(and(eq(incidentTimeline.incidentId, incidentId), eq(incidentTimeline.kind, "investigation_finished")));
    expect(finished).toHaveLength(1);
  });

  it("with the integration off, an approved dispatch still fails as not executed", async () => {
    const { packageId, decided } = await approvedDispatch();
    expect(decided).toMatchObject({ status: "failed", error: { message: expect.stringMatching(/not executed/) } });
    expect(await pkgRow(packageId)).toMatchObject({ status: "generated" });
    expect(await db.select().from(jobs).where(and(eq(jobs.type, DISPATCH_INVESTIGATION_JOB), eq(jobs.dedupeKey, `${DISPATCH_INVESTIGATION_JOB}:${packageId}`)))).toHaveLength(0);
  });
});
