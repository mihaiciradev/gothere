/**
 * External coding-agent adapter: Cursor Cloud Agents API v1 (https://cursor.com/docs/cloud-agent/api/endpoints).
 *
 * OFF unless EXTERNAL_AGENT=cursor, CURSOR_API_KEY and CURSOR_REPOSITORY_URL are all set (ADR-0014). Running an agent
 * spends Cursor credits, so enabling it needs the CTO's explicit authorization; nothing in tests or CI calls it.
 * Even when enabled, a run only starts after a human approves a HIGH-risk dispatch request bound to the package
 * content, and the agent can only push a `cursor/…` branch and open a pull request for human review.
 */

export type ExternalAgentStatus =
  | { configured: false; reason: string }
  | { configured: true; executor: string; monthlyRunLimit: number };

/** Reads EXTERNAL_AGENT, CURSOR_API_KEY, CURSOR_REPOSITORY_URL, CURSOR_STARTING_REF, EXTERNAL_AGENT_MONTHLY_RUN_LIMIT. */
export type ExternalAgentEnv = Readonly<Record<string, string | undefined>>;

export const CURSOR_EXECUTOR = "cursor-cloud-agent";

const NOT_CONNECTED =
  "No external coding agent is connected (running one spends paid credits and needs explicit authorization). The investigation package was generated but not executed.";

export function externalAgentStatus(env: ExternalAgentEnv = process.env): ExternalAgentStatus {
  if (env.EXTERNAL_AGENT !== "cursor") return { configured: false, reason: NOT_CONNECTED };
  if (!env.CURSOR_API_KEY || !env.CURSOR_REPOSITORY_URL) {
    return { configured: false, reason: "EXTERNAL_AGENT=cursor is set but CURSOR_API_KEY or CURSOR_REPOSITORY_URL is missing. Nothing was executed." };
  }
  const limit = Number(env.EXTERNAL_AGENT_MONTHLY_RUN_LIMIT ?? "1");
  return { configured: true, executor: CURSOR_EXECUTOR, monthlyRunLimit: Number.isInteger(limit) && limit >= 0 && limit <= 20 ? limit : 1 };
}

export type LaunchInput = {
  /** Deterministic per package, so a retried job can never start a second paid run (Cursor answers 409). */
  packageId: string;
  name: string;
  prompt: string;
};

export type LaunchResult = { agentId: string; runId: string | null; url: string | null; alreadyExisted: boolean };

export type RunState = {
  /** Cursor run status: CREATING, RUNNING, WAITING_FOR_BACKGROUND_WORK, FINISHED, ERROR, CANCELLED, EXPIRED. */
  status: string;
  terminal: boolean;
  succeeded: boolean;
  prUrl: string | null;
  branch: string | null;
};

export class ExternalAgentError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
    this.name = "ExternalAgentError";
  }

  /** 4xx other than 408/409/429 will not succeed on retry (bad key, bad repository, invalid request). */
  get permanent(): boolean {
    return this.status >= 400 && this.status < 500 && ![408, 409, 429].includes(this.status);
  }
}

export type ExternalAgentClient = {
  executor: string;
  launch(input: LaunchInput): Promise<LaunchResult>;
  runState(agentId: string, runId: string): Promise<RunState>;
};

const TERMINAL = new Set(["FINISHED", "ERROR", "CANCELLED", "EXPIRED"]);

/** Cursor's client-supplied agent id format is `bc-<uuid>`. */
export const cursorAgentId = (packageId: string) => `bc-${packageId}`;

export function createCursorClient(options: {
  apiKey: string;
  repositoryUrl: string;
  startingRef?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): ExternalAgentClient {
  const doFetch = options.fetch ?? fetch;
  const baseUrl = options.baseUrl ?? "https://api.cursor.com";
  const headers = { authorization: `Bearer ${options.apiKey}`, "content-type": "application/json", accept: "application/json" };

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await doFetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
    });
    const text = await response.text();
    const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!response.ok) {
      const error = (json.error ?? {}) as { code?: string; message?: string };
      // Never echo the request (it carries the key in a header, and the prompt); only the provider's error code.
      throw new ExternalAgentError(`Cursor API ${method} ${path.split("/").slice(0, 3).join("/")} failed: ${response.status} ${error.code ?? ""}`.trim(), response.status, error.code ?? null);
    }
    return json as T;
  }

  type Agent = { id: string; url?: string; latestRunId?: string };

  return {
    executor: CURSOR_EXECUTOR,
    async launch(input) {
      const agentId = cursorAgentId(input.packageId);
      try {
        const created = await call<{ agent: Agent; run?: { id: string } }>("POST", "/v1/agents", {
          agentId,
          name: input.name.slice(0, 100),
          prompt: { text: input.prompt },
          repos: [{ url: options.repositoryUrl, startingRef: options.startingRef ?? "main" }],
          workOnCurrentBranch: false,
          autoCreatePR: true,
          mode: "agent",
        });
        return { agentId: created.agent.id, runId: created.run?.id ?? created.agent.latestRunId ?? null, url: created.agent.url ?? null, alreadyExisted: false };
      } catch (error) {
        // Already launched by an earlier attempt of the same job: adopt it instead of starting another paid run.
        if (error instanceof ExternalAgentError && error.status === 409) {
          const agent = await call<Agent>("GET", `/v1/agents/${agentId}`);
          return { agentId: agent.id, runId: agent.latestRunId ?? null, url: agent.url ?? null, alreadyExisted: true };
        }
        throw error;
      }
    },
    async runState(agentId, runId) {
      const run = await call<{ status: string; git?: { branches?: { branch?: string; prUrl?: string }[] } }>("GET", `/v1/agents/${agentId}/runs/${runId}`);
      const branch = run.git?.branches?.find((b) => b.prUrl || b.branch);
      return {
        status: run.status,
        terminal: TERMINAL.has(run.status),
        succeeded: run.status === "FINISHED",
        prUrl: branch?.prUrl ?? null,
        branch: branch?.branch ?? null,
      };
    },
  };
}

/** The configured client, or null when the integration is off. */
export function externalAgentClient(env: ExternalAgentEnv = process.env): ExternalAgentClient | null {
  const status = externalAgentStatus(env);
  if (!status.configured) return null;
  return createCursorClient({ apiKey: env.CURSOR_API_KEY!, repositoryUrl: env.CURSOR_REPOSITORY_URL!, startingRef: env.CURSOR_STARTING_REF });
}
