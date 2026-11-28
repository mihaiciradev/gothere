/**
 * Isolated load and concurrency test (M5). Needs `pnpm build` first and the local Docker Postgres.
 *
 *   pnpm build && pnpm load:test [--users=300] [--duration=15] [--concurrency=40]
 *
 * - Creates/resets a SEPARATE database `gothere_load` on the local server (never `gothere`, never a remote host).
 * - Starts the production build (`next start -p 3100`) against it with the gate, AI and external agent OFF,
 *   simulator scenarios on, auth rate limits off (APP_ENV=test) so that sign-up is not the bottleneck.
 * - Phases: read throughput · sign-ups · flash-sale contention (more buyers than seats) · checkout throughput ·
 *   failure/recovery/idempotency · invariant verification straight from the database.
 * - Writes docs/reports/m5/load-results.json. Numbers are for THIS machine; see the report for what they do not prove.
 */
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import { Client } from "pg";
import { createDatabase } from "../src/infrastructure/db/client";
import { runMigrations } from "../src/infrastructure/db/migrate";
import { events, inventoryItems, organizations } from "../src/infrastructure/db/schema";
import { loadScriptEnv } from "./lib/env";

loadScriptEnv();
const arg = (name: string, fallback: number) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback);
const USERS = arg("users", 300);
const DURATION_S = arg("duration", 15);
const CONCURRENCY = arg("concurrency", 40);
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const HOT_CAPACITY = 150;

const base = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("Load tests run only against the local Docker database.");
const loadUrl = new URL(base);
loadUrl.pathname = "/gothere_load";
const LOAD_URL = loadUrl.toString();

// ---------- helpers ----------
type Sample = { ms: number; status: number };
const pct = (values: number[], p: number) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]! * 10) / 10;
};
function summarize(samples: Sample[], seconds: number) {
  const ms = samples.map((s) => s.ms);
  const byStatus: Record<string, number> = {};
  for (const s of samples) byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
  return { requests: samples.length, rps: Math.round((samples.length / seconds) * 10) / 10, p50: pct(ms, 50), p95: pct(ms, 95), p99: pct(ms, 99), max: pct(ms, 100), byStatus };
}
async function timed(input: string, init?: RequestInit): Promise<Sample & { body: unknown; response: Response }> {
  const started = performance.now();
  const response = await fetch(input, init);
  const text = await response.text();
  const ms = performance.now() - started;
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* html */
  }
  return { ms, status: response.status, body, response };
}
async function pool<T>(items: T[], concurrency: number, worker: (item: T, index: number) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        await worker(items[i]!, i);
      }
    }),
  );
}
async function forDuration(seconds: number, concurrency: number, task: () => Promise<Sample>): Promise<Sample[]> {
  const samples: Sample[] = [];
  const end = Date.now() + seconds * 1000;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (Date.now() < end) samples.push(await task());
    }),
  );
  return samples;
}
const json = (cookie: string, extra: Record<string, string> = {}) => ({ "content-type": "application/json", origin: BASE, cookie, ...extra });

// ---------- database ----------
async function prepareDatabase() {
  const admin = new Client({ connectionString: base.toString() });
  await admin.connect();
  await admin.query("DROP DATABASE IF EXISTS gothere_load WITH (FORCE)");
  await admin.query("CREATE DATABASE gothere_load");
  await admin.end();
  await runMigrations(LOAD_URL);
  const { db, pool: p } = createDatabase(LOAD_URL, 2);
  const [org] = await db.insert(organizations).values({ slug: "load-org", name: "Load Test Org" }).returning();
  const [event] = await db
    .insert(events)
    .values({
      organizationId: org!.id,
      slug: "load-arena",
      title: "Load Arena",
      summary: "Load test",
      description: "Load test event",
      venueName: "Arena",
      city: "Bucharest",
      countryCode: "RO",
      timeZone: "Europe/Bucharest",
      startsAt: new Date("2030-07-01T18:00:00Z"),
      endsAt: new Date("2030-07-02T02:00:00Z"),
      status: "published",
    })
    .returning();
  const [hot, general] = await db
    .insert(inventoryItems)
    .values([
      { organizationId: org!.id, eventId: event!.id, kind: "admission", name: "Hot Session", priceMinor: 3000, currency: "EUR", capacity: HOT_CAPACITY, maxPerOrder: 2, status: "on_sale" },
      { organizationId: org!.id, eventId: event!.id, kind: "admission", name: "General", priceMinor: 5000, currency: "EUR", capacity: 1_000_000, maxPerOrder: 10, status: "on_sale" },
    ])
    .returning();
  await p.end();
  return { eventId: event!.id, hotId: hot!.id, generalId: general!.id };
}

// ---------- server ----------
async function startServer(cronSecret: string) {
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      APP_ENV: "test",
      DATABASE_URL: LOAD_URL,
      DATABASE_POOL_MAX: "10",
      BETTER_AUTH_URL: BASE,
      SITE_ACCESS_PASSWORD: "",
      ANTHROPIC_API_KEY: "",
      AI_MODEL_FAST: "",
      AI_MONTHLY_BUDGET_MINOR: "",
      EXTERNAL_AGENT: "off",
      CURSOR_API_KEY: "",
      PAYMENT_SIMULATOR_SCENARIOS: "enabled",
      CRON_SECRET: cronSecret,
      LOG_LEVEL: "error",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const log: string[] = [];
  const keep = (chunk: Buffer) => {
    log.push(chunk.toString());
    if (log.length > 200) log.shift();
  };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  child.on("exit", (code) => {
    if (code) console.error(`load server exited with ${code}:
${log.join("").slice(-3000)}`);
  });
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${BASE}/api/events`)).ok) return child;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error("server did not start");
}

// ---------- phases ----------
async function main() {
  const ids = await prepareDatabase();
  const cronSecret = randomBytes(24).toString("hex");
  const server = await startServer(cronSecret);
  const results: Record<string, unknown> = {
    machine: { cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, memoryGb: Math.round(os.totalmem() / 1e9), platform: `${os.platform()} ${os.release()}`, node: process.version },
    config: { users: USERS, durationSeconds: DURATION_S, concurrency: CONCURRENCY, dbPoolMaxPerProcess: 10, server: "next start (single Node process)", database: "PostgreSQL 17 in local Docker" },
  };
  try {
    // Warm-up (route compilation is already done by the build; this fills connection pools and caches).
    await forDuration(2, 5, () => timed(`${BASE}/api/events`));

    // A. Read throughput.
    const eventsList = await forDuration(DURATION_S, CONCURRENCY, () => timed(`${BASE}/api/events`));
    const eventDetail = await forDuration(DURATION_S, CONCURRENCY, () => timed(`${BASE}/api/events/load-arena`));
    const eventPage = await forDuration(DURATION_S, Math.min(CONCURRENCY, 20), () => timed(`${BASE}/events/load-arena`));
    results.reads = { "GET /api/events": summarize(eventsList, DURATION_S), "GET /api/events/:slug": summarize(eventDetail, DURATION_S), "GET /events/:slug (HTML)": summarize(eventPage, DURATION_S) };
    console.log("reads", JSON.stringify(results.reads));

    // B. Sign-ups (password hashing dominates).
    const cookies: string[] = [];
    const signups: Sample[] = [];
    const t0 = performance.now();
    await pool(Array.from({ length: USERS }), 20, async (_, i) => {
      const r = await timed(`${BASE}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE },
        body: JSON.stringify({ name: `Load ${i}`, email: `load-${i}-${randomUUID().slice(0, 6)}@example.test`, password: `load-${randomUUID()}` }),
      });
      signups.push(r);
      const cookie = r.response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
      cookies[i] = cookie;
    });
    results.signups = summarize(signups, (performance.now() - t0) / 1000);
    console.log("signups", JSON.stringify(results.signups));

    // C. Flash sale: every user tries to buy 1 of HOT_CAPACITY seats at the same instant, then pays.
    const reserveSamples: Sample[] = [];
    const paySamples: Sample[] = [];
    const reserved: { cookie: string; id: string }[] = [];
    const t1 = performance.now();
    await Promise.all(
      cookies.map(async (cookie) => {
        const r = await timed(`${BASE}/api/reservations`, {
          method: "POST",
          headers: json(cookie, { "idempotency-key": randomUUID() }),
          body: JSON.stringify({ eventId: ids.eventId, items: [{ inventoryItemId: ids.hotId, quantity: 1 }] }),
        });
        reserveSamples.push(r);
        if (r.status === 201) reserved.push({ cookie, id: (r.body as { data: { id: string } }).data.id });
      }),
    );
    const reserveSeconds = (performance.now() - t1) / 1000;
    await Promise.all(
      reserved.map(async ({ cookie, id }) => {
        paySamples.push(
          await timed(`${BASE}/api/reservations/${id}/payments`, {
            method: "POST",
            headers: json(cookie, { "idempotency-key": randomUUID() }),
            body: JSON.stringify({ scenario: "success" }),
          }),
        );
      }),
    );
    results.flashSale = {
      buyers: USERS,
      seats: HOT_CAPACITY,
      reserve: summarize(reserveSamples, reserveSeconds),
      pay: summarize(paySamples, (performance.now() - t1) / 1000 - reserveSeconds),
      reservationsGranted: reserved.length,
    };
    console.log("flashSale", JSON.stringify(results.flashSale));

    // D. Sustained checkout throughput: reserve + pay on an uncontended item, users rotate.
    const checkout: Sample[] = [];
    let cursor = 0;
    const tStart = performance.now();
    const end = Date.now() + DURATION_S * 1000;
    let completed = 0;
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        while (Date.now() < end) {
          const cookie = cookies[cursor++ % cookies.length]!;
          const started = performance.now();
          const r = await timed(`${BASE}/api/reservations`, {
            method: "POST",
            headers: json(cookie, { "idempotency-key": randomUUID() }),
            body: JSON.stringify({ eventId: ids.eventId, items: [{ inventoryItemId: ids.generalId, quantity: 2 }] }),
          });
          if (r.status !== 201) {
            checkout.push({ ms: performance.now() - started, status: r.status });
            continue;
          }
          const p = await timed(`${BASE}/api/reservations/${(r.body as { data: { id: string } }).data.id}/payments`, {
            method: "POST",
            headers: json(cookie, { "idempotency-key": randomUUID() }),
            body: JSON.stringify({ scenario: "success" }),
          });
          checkout.push({ ms: performance.now() - started, status: p.status });
          if (p.status === 201) completed++;
        }
      }),
    );
    results.checkout = { ...summarize(checkout, (performance.now() - tStart) / 1000), completedOrders: completed, ordersPerSecond: Math.round((completed / ((performance.now() - tStart) / 1000)) * 10) / 10 };
    console.log("checkout", JSON.stringify(results.checkout));

    // E. Failures, recovery and idempotency on a few users.
    const probe = cookies.slice(0, 20);
    const outcomes: Record<string, unknown> = {};
    // Idempotent replay: same key twice → same reservation, one hold.
    {
      const key = randomUUID();
      const body = JSON.stringify({ eventId: ids.eventId, items: [{ inventoryItemId: ids.generalId, quantity: 1 }] });
      const [a, b] = await Promise.all([
        timed(`${BASE}/api/reservations`, { method: "POST", headers: json(probe[0]!, { "idempotency-key": key }), body }),
        timed(`${BASE}/api/reservations`, { method: "POST", headers: json(probe[0]!, { "idempotency-key": key }), body }),
      ]);
      const idA = (a.body as { data?: { id: string } }).data?.id;
      const idB = (b.body as { data?: { id: string } }).data?.id;
      const payKey = randomUUID();
      const [p1, p2] = await Promise.all(
        [0, 1].map(() => timed(`${BASE}/api/reservations/${idA}/payments`, { method: "POST", headers: json(probe[0]!, { "idempotency-key": payKey }), body: JSON.stringify({ scenario: "success" }) })),
      );
      outcomes.idempotentReplay = { statuses: [a.status, b.status], sameReservation: Boolean(idA) && idA === idB, paymentStatuses: [p1!.status, p2!.status], reservationId: idA };
    }
    // Declined then retried; provider timeout then reconciled.
    {
      const r1 = await timed(`${BASE}/api/reservations`, { method: "POST", headers: json(probe[1]!, { "idempotency-key": randomUUID() }), body: JSON.stringify({ eventId: ids.eventId, items: [{ inventoryItemId: ids.generalId, quantity: 1 }] }) });
      const id1 = (r1.body as { data: { id: string } }).data.id;
      const declined = await timed(`${BASE}/api/reservations/${id1}/payments`, { method: "POST", headers: json(probe[1]!, { "idempotency-key": randomUUID() }), body: JSON.stringify({ scenario: "decline" }) });
      const retried = await timed(`${BASE}/api/reservations/${id1}/payments`, { method: "POST", headers: json(probe[1]!, { "idempotency-key": randomUUID() }), body: JSON.stringify({ scenario: "success" }) });
      const r2 = await timed(`${BASE}/api/reservations`, { method: "POST", headers: json(probe[2]!, { "idempotency-key": randomUUID() }), body: JSON.stringify({ eventId: ids.eventId, items: [{ inventoryItemId: ids.generalId, quantity: 1 }] }) });
      const id2 = (r2.body as { data: { id: string } }).data.id;
      const timeout = await timed(`${BASE}/api/reservations/${id2}/payments`, { method: "POST", headers: json(probe[2]!, { "idempotency-key": randomUUID() }), body: JSON.stringify({ scenario: "timeout" }) });
      outcomes.declineThenRetry = { declined: (declined.body as { data?: { status?: string } }).data?.status ?? declined.status, retried: retried.status, reservationId: id1 };
      outcomes.timeoutThenReconcile = { firstResponse: (timeout.body as { data?: { status?: string } }).data?.status ?? timeout.status, reservationId: id2 };
    }
    // Maintenance pass (what Vercel Cron triggers): reconciles unknown payments, runs due jobs.
    const client = new Client({ connectionString: LOAD_URL });
    await client.connect();
    await client.query("UPDATE jobs SET run_at = now() WHERE status = 'queued'");
    for (let i = 0; i < 3; i++) await fetch(`${BASE}/api/operations/run`, { method: "POST", headers: { authorization: `Bearer ${cronSecret}` } });
    const reconciled = await client.query("SELECT status FROM reservations WHERE id = $1", [outcomes.timeoutThenReconcile && (outcomes.timeoutThenReconcile as { reservationId: string }).reservationId]);
    (outcomes.timeoutThenReconcile as Record<string, unknown>).afterMaintenance = reconciled.rows[0]?.status;
    const retriedRow = await client.query("SELECT status FROM reservations WHERE id = $1", [(outcomes.declineThenRetry as { reservationId: string }).reservationId]);
    (outcomes.declineThenRetry as Record<string, unknown>).reservation = retriedRow.rows[0]?.status;
    const replay = await client.query(
      "SELECT (SELECT count(*)::int FROM orders WHERE reservation_id = $1) AS orders, (SELECT count(*)::int FROM payment_attempts WHERE reservation_id = $1) AS attempts",
      [(outcomes.idempotentReplay as { reservationId: string }).reservationId],
    );
    (outcomes.idempotentReplay as Record<string, unknown>).db = replay.rows[0];
    results.recovery = outcomes;
    console.log("recovery", JSON.stringify(outcomes));

    // F. Invariants straight from the database.
    const inv = await client.query(`
      SELECT
        (SELECT json_agg(json_build_object('name', name, 'capacity', capacity, 'reserved', reserved, 'sold', sold)) FROM inventory_items) AS items,
        (SELECT count(*)::int FROM inventory_items WHERE reserved + sold > capacity) AS oversold_items,
        (SELECT count(*)::int FROM tickets t JOIN inventory_items i ON i.id = t.inventory_item_id WHERE i.name = 'Hot Session') AS hot_tickets,
        (SELECT count(*)::int FROM (
           SELECT i.id FROM inventory_items i
           LEFT JOIN tickets t ON t.inventory_item_id = i.id
           GROUP BY i.id, i.sold HAVING count(t.id) <> i.sold) x) AS sold_counter_mismatches,
        (SELECT count(*)::int FROM (SELECT reservation_id FROM payment_attempts WHERE disposition = 'accepted' GROUP BY reservation_id HAVING count(*) > 1) d) AS double_accepted,
        (SELECT count(*)::int FROM orders) AS orders,
        (SELECT count(*)::int FROM payment_attempts WHERE status = 'succeeded' AND disposition = 'none') AS unprocessed_successes,
        (SELECT count(*)::int FROM jobs WHERE status = 'dead') AS dead_jobs`);
    results.invariants = inv.rows[0];
    console.log("invariants", JSON.stringify(results.invariants));
    await client.end();
  } finally {
    server.kill();
  }
  mkdirSync("docs/reports/m5", { recursive: true });
  writeFileSync("docs/reports/m5/load-results.json", `${JSON.stringify({ measuredAt: new Date().toISOString(), ...results }, null, 2)}\n`);
  console.log("wrote docs/reports/m5/load-results.json");
}

await main();
