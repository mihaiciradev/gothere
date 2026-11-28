import { and, desc, eq, sql } from "drizzle-orm";
import type { Database, DbExecutor } from "@/infrastructure/db/client";
import { investigationPackages } from "@/infrastructure/db/schema";
import { AppError } from "@/shared/errors";
import { assertUuid } from "@/shared/ids";
import { addTimelineEntry, loadIncident } from "./incidents";
import { buildDiagnosticReport, renderReportMarkdown } from "./report";

export type Attribution = { actorType: "user" | "ai_agent" | "system"; actorUserId: string | null };

/**
 * Creates (or returns, within an hour) a sanitized investigation package for an external coding agent. Status
 * `generated` means nothing has run: the package is a document until a human-approved dispatch executes it.
 */
export async function generateInvestigationPackage(
  db: DbExecutor,
  incidentId: string,
  environment: { appEnv: string; commit: string | null },
  attribution: Attribution,
) {
  const detail = await loadIncident(db, incidentId);
  const [recent] = await db
    .select()
    .from(investigationPackages)
    .where(and(eq(investigationPackages.incidentId, incidentId), eq(investigationPackages.status, "generated"), sql`${investigationPackages.createdAt} > now() - interval '1 hour'`))
    .orderBy(desc(investigationPackages.createdAt))
    .limit(1);
  if (recent) return { packageId: recent.id, status: recent.status, reused: true };

  const report = buildDiagnosticReport(detail, environment);
  const [created] = await db
    .insert(investigationPackages)
    .values({ incidentId, status: "generated", report: { ...report, markdown: renderReportMarkdown(report) }, createdByUserId: attribution.actorUserId })
    .returning({ id: investigationPackages.id, status: investigationPackages.status });
  await addTimelineEntry(db, incidentId, { kind: "investigation_package", actorType: attribution.actorType, actorUserId: attribution.actorUserId, detail: { packageId: created!.id, executed: false } });
  return { packageId: created!.id, status: created!.status, reused: false };
}

export async function getInvestigationPackage(db: DbExecutor, packageId: string) {
  assertUuid(packageId, "Investigation package");
  const [row] = await db.select().from(investigationPackages).where(eq(investigationPackages.id, packageId));
  if (!row) throw new AppError("NOT_FOUND", "Investigation package not found.");
  return row;
}

/** Marks that a human-approval request for external execution exists. Execution itself is a separate, approved step. */
export async function markDispatchRequested(db: DbExecutor, packageId: string) {
  await db
    .update(investigationPackages)
    .set({ status: "dispatch_requested" })
    .where(and(eq(investigationPackages.id, packageId), eq(investigationPackages.status, "generated")));
}

/** Records the outcome of an approved dispatch attempt. Only an adapter that really started a run may pass `dispatched`. */
export async function recordDispatchOutcome(
  db: DbExecutor,
  packageId: string,
  outcome: { status: "dispatched" | "failed"; executor: string; externalRef?: string | null },
) {
  await db
    .update(investigationPackages)
    .set({ status: outcome.status, executor: outcome.executor, externalRef: outcome.externalRef ?? null })
    .where(eq(investigationPackages.id, packageId));
}

/** What the incidents module needs from an external coding agent; bound to Cursor in the composition root. */
export type ExternalAgentPort = {
  executor: string;
  launch(input: { packageId: string; name: string; prompt: string }): Promise<{ agentId: string; runId: string | null; url: string | null; alreadyExisted: boolean }>;
  runState(agentId: string, runId: string): Promise<{ status: string; terminal: boolean; succeeded: boolean; prUrl: string | null; branch: string | null }>;
  cancelRun(agentId: string, runId: string): Promise<void>;
  isPermanentError?(error: unknown): boolean;
};

export const DISPATCH_INVESTIGATION_JOB = "investigation.dispatch";

/** Links from the provider are rendered in the Control Center: keep only plain https URLs. */
export function safeHttpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * External runs counted against the monthly ceiling (UTC calendar month): every package whose launch slot was taken
 * this month — launching, started, finished or failed after starting. Refused launches release their slot.
 */
export async function externalRunsThisMonth(db: DbExecutor, executor: string): Promise<number> {
  const result = await db.execute<{ runs: number }>(sql`
    SELECT count(*)::int AS runs FROM investigation_packages
    WHERE executor = ${executor} AND external_started_at IS NOT NULL
      AND external_started_at >= date_trunc('month', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc'`);
  return result.rows[0]?.runs ?? 0;
}

/** Instructions wrapped around the sanitized report. The agent gets nothing else from this system. */
export function agentPrompt(markdown: string): string {
  return [
    "You are investigating a production incident in the gothere repository. The sanitized diagnostic report follows.",
    "Rules: work only on a new branch and open a pull request for human review; never merge, push to main, deploy,",
    "edit applied migrations in drizzle/, touch .env files, secrets, CI configuration or AGENTS.md/CLAUDE.md.",
    "Start with a failing regression test that reproduces the incident, then the smallest fix. Run `pnpm check`.",
    "If the evidence is insufficient, say so in the pull request description instead of guessing.",
    "",
    markdown,
  ].join("\n");
}

/**
 * Takes this package's launch slot under a global advisory lock, so concurrent approvals can never exceed the
 * monthly ceiling. Idempotent: a package that already holds its slot keeps it (job retries).
 */
async function reserveLaunchSlot(db: Database, packageId: string, executor: string, monthlyRunLimit: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('gothere:external-agent-runs'))`);
    const [pkg] = await tx.select().from(investigationPackages).where(eq(investigationPackages.id, packageId)).for("update");
    if (!pkg || pkg.status !== "dispatch_requested") return false;
    if (pkg.externalStartedAt) return true;
    if ((await externalRunsThisMonth(tx, executor)) >= monthlyRunLimit) return false;
    await tx
      .update(investigationPackages)
      .set({ executor, externalStatus: "LAUNCHING", externalStartedAt: sql`now()` })
      .where(eq(investigationPackages.id, packageId));
    return true;
  });
}

/**
 * Job: starts the external run for an approved dispatch. The slot is reserved first (short transaction); the network
 * call happens outside any transaction; a retried job adopts the run an earlier attempt started (deterministic agent
 * id → 409 agent_id_conflict), so it never pays twice. Transient errors retry with backoff (job max 3 attempts).
 */
export async function dispatchInvestigation(db: Database, agent: ExternalAgentPort, packageId: string, limits: { monthlyRunLimit: number }) {
  const pkg = await getInvestigationPackage(db, packageId);
  if (pkg.status !== "dispatch_requested") return { started: false, reason: `package is ${pkg.status}` };
  if (!(await reserveLaunchSlot(db, packageId, agent.executor, limits.monthlyRunLimit))) {
    await db
      .update(investigationPackages)
      .set({ status: "failed", executor: agent.executor, externalStatus: "LIMIT_REACHED" })
      .where(and(eq(investigationPackages.id, packageId), eq(investigationPackages.status, "dispatch_requested")));
    await addTimelineEntry(db, pkg.incidentId, { kind: "investigation_not_executed", actorType: "system", actorUserId: null, detail: { packageId, executed: false, reason: "monthly external run limit reached" } });
    return { started: false, reason: "monthly external run limit reached" };
  }
  const markdown = String((pkg.report as { markdown?: string }).markdown ?? "");
  let launched;
  try {
    launched = await agent.launch({ packageId, name: `gothere incident ${pkg.incidentId.slice(0, 8)}`, prompt: agentPrompt(markdown) });
  } catch (error) {
    if (agent.isPermanentError?.(error)) {
      // Refused by the provider: nothing ran, so the slot is released (externalStartedAt cleared).
      await db
        .update(investigationPackages)
        .set({ status: "failed", executor: agent.executor, externalStatus: "REFUSED", externalStartedAt: null })
        .where(eq(investigationPackages.id, packageId));
      await addTimelineEntry(db, pkg.incidentId, { kind: "investigation_not_executed", actorType: "system", actorUserId: null, detail: { packageId, executed: false, reason: "external agent refused the request" } });
      return { started: false, reason: "external agent refused the request" };
    }
    throw error; // transient: the job retries with backoff and keeps the slot
  }
  await db
    .update(investigationPackages)
    .set({
      status: "dispatched",
      executor: agent.executor,
      externalRef: `${launched.agentId}/${launched.runId ?? ""}`,
      externalUrl: safeHttpsUrl(launched.url),
      externalStatus: "CREATING",
      externalSyncedAt: sql`now()`,
    })
    .where(and(eq(investigationPackages.id, packageId), eq(investigationPackages.status, "dispatch_requested")));
  await addTimelineEntry(db, pkg.incidentId, { kind: "investigation_dispatched", actorType: "system", actorUserId: null, detail: { packageId, executed: true, executor: agent.executor, adopted: launched.alreadyExisted } });
  return { started: true, agentId: launched.agentId };
}

/**
 * Maintenance stage: polls dispatched runs (at most `limit`, each at most every 2 minutes), records outcomes and the
 * pull request, and cancels runs still active after `maxRunMinutes` (Cursor documents no maximum run time).
 */
export async function syncExternalInvestigations(db: DbExecutor, agent: ExternalAgentPort, options: { limit?: number; maxRunMinutes?: number } = {}) {
  const due = await db
    .select({ pkg: investigationPackages, overdue: sql<boolean>`${investigationPackages.externalStartedAt} < now() - make_interval(mins => ${options.maxRunMinutes ?? 60})` })
    .from(investigationPackages)
    .where(
      and(
        eq(investigationPackages.status, "dispatched"),
        eq(investigationPackages.executor, agent.executor),
        sql`(${investigationPackages.externalSyncedAt} IS NULL OR ${investigationPackages.externalSyncedAt} < now() - interval '2 minutes')`,
      ),
    )
    .limit(options.limit ?? 5);
  let updated = 0;
  for (const { pkg, overdue } of due) {
    const [agentId, runId] = (pkg.externalRef ?? "").split("/");
    if (!agentId || !runId) continue;
    let state = await agent.runState(agentId, runId);
    let cancelled = false;
    if (!state.terminal && overdue) {
      await agent.cancelRun(agentId, runId);
      state = { ...state, status: "CANCELLED", terminal: true, succeeded: false };
      cancelled = true;
    }
    const status = state.terminal ? (state.succeeded ? "completed" : "failed") : "dispatched";
    await db
      .update(investigationPackages)
      .set({ status, externalStatus: cancelled ? "CANCELLED_MAX_DURATION" : state.status, externalPrUrl: safeHttpsUrl(state.prUrl) ?? pkg.externalPrUrl, externalSyncedAt: sql`now()` })
      .where(and(eq(investigationPackages.id, pkg.id), eq(investigationPackages.status, "dispatched")));
    if (state.terminal) {
      await addTimelineEntry(db, pkg.incidentId, { kind: "investigation_finished", actorType: "system", actorUserId: null, detail: { packageId: pkg.id, executed: true, outcome: cancelled ? "cancelled after the maximum duration" : state.status, prUrl: state.prUrl } });
    }
    updated += 1;
  }
  return updated;
}
