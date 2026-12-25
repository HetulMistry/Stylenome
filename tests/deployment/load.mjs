// Loads the private stack through its gateway, first with readers alone and then
// while the worker empties a queue of fixture scans. Runs inside the stack, where
// port 8082 believes a forwarded address, so each virtual visitor gets the same
// request limits as a real one. Use a disposable stack: it registers an account.
// See docs/performance.md.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { Agent, request } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

const seconds = Number(process.env.SECONDS ?? 20);
const steps = (process.env.READERS ?? "10,50,100").split(",").map(Number);
const queued = Number(process.env.SCANS ?? 40);
const agent = new Agent({ keepAlive: true, maxSockets: Infinity });
const origin = "http://127.0.0.1:8080";
let cookie = "";
let visitor = 0;

function call(path, { body, port = 8082 } = {}) {
  const n = visitor++ % 60_000;
  const { promise, resolve, reject } = Promise.withResolvers();
  const sent = request(
    {
      agent,
      path,
      port,
      host: "gateway",
      method: body ? "POST" : "GET",
      headers: {
        host: port === 8082 ? "_" : "127.0.0.1",
        origin,
        cookie,
        "accept-encoding": "gzip",
        "x-forwarded-for": `10.9.${n >> 8}.${n & 255}`,
        ...(body && { "content-type": "application/json" }),
      },
    },
    (reply) => {
      const chunks = [];
      reply.on("data", (chunk) => chunks.push(chunk));
      reply.on("error", reject);
      reply.on("end", () =>
        resolve({
          status: reply.statusCode,
          cookie: reply.headers["set-cookie"]?.[0].split(";")[0],
          json: () => JSON.parse(Buffer.concat(chunks)),
        }),
      );
    },
  );
  sent.setTimeout(30_000, () => sent.destroy(new Error("timeout")));
  sent.on("error", reject);
  sent.end(body && JSON.stringify(body));
  return promise;
}

const paths = [
  "/",
  "/app",
  "/api/v1/auth/session",
  "/api/v1/projects",
  "/api/v1/library",
];
async function read(readers, name, until) {
  const times = [];
  const failed = {};
  const begin = performance.now();
  await Promise.all(
    Array.from({ length: readers }, async (_, reader) => {
      for (let i = reader; !until(performance.now() - begin); i++) {
        const start = performance.now();
        const status = await call(paths[i % paths.length]).then(
          (reply) => reply.status,
          (error) => error.code ?? error.message,
        );
        times.push(performance.now() - start);
        if (status !== 200) failed[status] = (failed[status] ?? 0) + 1;
      }
    }),
  );
  times.sort((a, b) => a - b);
  const at = (share) => Math.round(times[Math.floor(times.length * share)]);
  const perSecond = times.length / ((performance.now() - begin) / 1000);
  console.log(
    JSON.stringify({
      name,
      readers,
      requests: times.length,
      perSecond: Math.round(perSecond),
      medianMs: at(0.5),
      p95Ms: at(0.95),
      p99Ms: at(0.99),
      failed,
    }),
  );
  assert.deepEqual(failed, {}, `${name}: some requests failed`);
}

const account = await call("/api/v1/auth/register", {
  port: 8080,
  body: {
    name: "Load",
    email: "load@example.test",
    password: `load-${randomUUID()}`,
  },
});
assert.equal(account.status, 201, "The stack already has an account");
cookie = account.cookie;
const project = (
  await call("/api/v1/projects", {
    body: { name: "Load", url: "https://stylenome.test/" },
  })
).json();

for (const readers of steps)
  await read(readers, "reading", (ms) => ms > seconds * 1000);

const scans = await Promise.all(
  Array.from({ length: queued }, async () => {
    const reply = await call(`/api/v1/projects/${project.id}/scans`, {
      body: { mode: "single-page" },
    });
    assert.equal(reply.status, 202);
    return reply.json().id;
  }),
);
const begin = performance.now();
let done = false;
const drain = (async () => {
  const finished = new Map();
  while (finished.size < scans.length) {
    assert(performance.now() - begin < 600_000, "The queue did not empty");
    await sleep(500);
    for (const id of scans) {
      if (finished.has(id)) continue;
      const { status } = (await call(`/api/v1/scans/${id}`)).json();
      if (status === "completed" || status === "failed")
        finished.set(id, status);
    }
  }
  return [...finished.values()].filter((status) => status === "failed").length;
})().finally(() => (done = true));
await read(steps[0], "reading while scanning", () => done);
const failures = await drain;
const took = Number(((performance.now() - begin) / 1000).toFixed(1));
console.log(JSON.stringify({ name: "scans", queued, failures, seconds: took }));
assert.equal(failures, 0, "Some scans failed");
agent.destroy();
