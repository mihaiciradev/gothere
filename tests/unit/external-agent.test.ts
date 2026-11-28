import { describe, expect, it } from "vitest";
import { ExternalAgentError, createCursorClient, cursorAgentId, externalAgentClient, externalAgentStatus } from "@/infrastructure/external-agent";

type Call = { url: string; init: RequestInit };

/** A scripted fetch: no network, records every request. */
function fakeFetch(responses: { status: number; body: unknown }[]) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift() ?? { status: 500, body: {} };
    return new Response(JSON.stringify(next.body), { status: next.status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const packageId = "0b6c2f4e-6c0e-4b8e-9c1a-1f2e3d4c5b6a";

describe("external agent configuration", () => {
  it("is off unless explicitly enabled with a key and a repository", () => {
    expect(externalAgentStatus({})).toMatchObject({ configured: false });
    expect(externalAgentStatus({ EXTERNAL_AGENT: "cursor" })).toMatchObject({ configured: false, reason: expect.stringMatching(/missing/) });
    expect(externalAgentStatus({ EXTERNAL_AGENT: "off", CURSOR_API_KEY: "key_1234567890", CURSOR_REPOSITORY_URL: "https://github.com/o/r" })).toMatchObject({ configured: false });
    expect(externalAgentClient({})).toBeNull();
    expect(
      externalAgentStatus({ EXTERNAL_AGENT: "cursor", CURSOR_API_KEY: "key_1234567890", CURSOR_REPOSITORY_URL: "https://github.com/o/r" }),
    ).toEqual({ configured: true, executor: "cursor-cloud-agent", monthlyRunLimit: 1, maxRunMinutes: 60 });
  });

  it("the monthly run limit defaults to 1 and is bounded", () => {
    const base = { EXTERNAL_AGENT: "cursor", CURSOR_API_KEY: "key_1234567890", CURSOR_REPOSITORY_URL: "https://github.com/o/r" };
    expect(externalAgentStatus({ ...base, EXTERNAL_AGENT_MONTHLY_RUN_LIMIT: "3" })).toMatchObject({ monthlyRunLimit: 3 });
    expect(externalAgentStatus({ ...base, EXTERNAL_AGENT_MONTHLY_RUN_LIMIT: "999" })).toMatchObject({ monthlyRunLimit: 1 });
  });
});

describe("Cursor Cloud Agents client (v1)", () => {
  it("launches one agent per package on a new branch with a pull request, authenticated by Bearer key", async () => {
    const { impl, calls } = fakeFetch([
      { status: 201, body: { agent: { id: cursorAgentId(packageId), url: "https://cursor.com/agents/x", latestRunId: "run-1" }, run: { id: "run-1", status: "CREATING" } } },
    ]);
    const client = createCursorClient({ apiKey: "key_secret_value", repositoryUrl: "https://github.com/o/r", fetch: impl, baseUrl: "https://api.test" });
    const result = await client.launch({ packageId, name: "incident", prompt: "Investigate" });

    expect(result).toEqual({ agentId: `bc-${packageId}`, runId: "run-1", url: "https://cursor.com/agents/x", alreadyExisted: false });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.test/v1/agents");
    expect(calls[0]!.init.method).toBe("POST");
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer key_secret_value");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      agentId: `bc-${packageId}`,
      name: "incident",
      prompt: { text: "Investigate" },
      repos: [{ url: "https://github.com/o/r", startingRef: "main" }],
      workOnCurrentBranch: false,
      autoCreatePR: true,
      mode: "agent",
    });
  });

  it("adopts the existing agent on 409 instead of starting a second paid run", async () => {
    const { impl, calls } = fakeFetch([
      { status: 409, body: { error: { code: "agent_id_conflict", message: "exists" } } },
      { status: 200, body: { id: `bc-${packageId}`, url: "https://cursor.com/agents/x", latestRunId: "run-7" } },
    ]);
    const client = createCursorClient({ apiKey: "k_1234567890", repositoryUrl: "https://github.com/o/r", fetch: impl });
    const result = await client.launch({ packageId, name: "incident", prompt: "Investigate" });
    expect(result).toMatchObject({ runId: "run-7", alreadyExisted: true });
    expect(calls.map((c) => c.init.method)).toEqual(["POST", "GET"]);
  });

  it("adopts only on agent_id_conflict; other 409s (e.g. agent_archived) are permanent and never adopted", async () => {
    const { impl, calls } = fakeFetch([{ status: 409, body: { error: { code: "agent_archived", message: "archived" } } }]);
    const client = createCursorClient({ apiKey: "k_1234567890", repositoryUrl: "https://github.com/o/r", fetch: impl });
    const error = await client.launch({ packageId, name: "n", prompt: "p" }).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 409, code: "agent_archived", permanent: true });
    expect(calls).toHaveLength(1);
  });

  it("reads the top-level error shape of 401 responses, pins a model when configured, and cancels runs", async () => {
    const { impl, calls } = fakeFetch([
      { status: 401, body: { code: "unauthorized", message: "bad key" } },
      { status: 201, body: { agent: { id: `bc-${packageId}`, url: "https://cursor.com/agents/x" }, run: { id: "run-1" } } },
      { status: 200, body: { id: "run-1" } },
      { status: 409, body: { error: { code: "run_not_cancellable", message: "done" } } },
    ]);
    const client = createCursorClient({ apiKey: "k_1234567890", repositoryUrl: "https://github.com/o/r", fetch: impl, model: "some-model" });
    expect(await client.launch({ packageId, name: "n", prompt: "p" }).catch((e: unknown) => e)).toMatchObject({ status: 401, code: "unauthorized", permanent: true });
    await client.launch({ packageId, name: "n", prompt: "p" });
    expect(JSON.parse(String(calls[1]!.init.body)).model).toEqual({ id: "some-model" });
    await client.cancelRun("bc-1", "run-1");
    expect(calls[2]!.url).toBe("https://api.cursor.com/v1/agents/bc-1/runs/run-1/cancel");
    await expect(client.cancelRun("bc-1", "run-1")).resolves.toBeUndefined(); // already terminal
  });

  it("maps run status and extracts the pull request", async () => {
    const { impl } = fakeFetch([
      { status: 200, body: { status: "RUNNING" } },
      { status: 200, body: { status: "FINISHED", git: { branches: [{ repoUrl: "github.com/o/r", branch: "cursor/fix", prUrl: "https://github.com/o/r/pull/9" }] } } },
      { status: 200, body: { status: "ERROR" } },
    ]);
    const client = createCursorClient({ apiKey: "k_1234567890", repositoryUrl: "https://github.com/o/r", fetch: impl });
    expect(await client.runState("bc-1", "run-1")).toMatchObject({ terminal: false, succeeded: false });
    expect(await client.runState("bc-1", "run-1")).toEqual({ status: "FINISHED", terminal: true, succeeded: true, prUrl: "https://github.com/o/r/pull/9", branch: "cursor/fix" });
    expect(await client.runState("bc-1", "run-1")).toMatchObject({ terminal: true, succeeded: false });
  });

  it("errors carry the status and provider code, never the key or the prompt", async () => {
    const { impl } = fakeFetch([{ status: 401, body: { error: { code: "unauthorized", message: "bad key" } } }]);
    const client = createCursorClient({ apiKey: "key_must_not_leak", repositoryUrl: "https://github.com/o/r", fetch: impl });
    const error = await client.launch({ packageId, name: "n", prompt: "secret prompt" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ExternalAgentError);
    expect((error as ExternalAgentError).permanent).toBe(true);
    expect(String((error as Error).message)).not.toMatch(/key_must_not_leak|secret prompt/);
    expect(new ExternalAgentError("x", 429, null).permanent).toBe(false);
    expect(new ExternalAgentError("x", 503, null).permanent).toBe(false);
  });
});
