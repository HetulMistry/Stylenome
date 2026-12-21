/**
 * Evidence for the Redis decision in docs/adr/0015-redis.md. Counts requests for
 * a rate limit in this process, in Redis and in PostgreSQL, and reads one file
 * from disk and from Redis. Needs Docker. It starts two temporary containers on
 * loopback ports and stops them at the end.
 */
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { setTimeout as wait } from "node:timers/promises";

const { Pool } = createRequire(
  new URL("../packages/database/package.json", import.meta.url),
)("pg");
const docker = (...args) => execFileSync("docker", args).toString().trim();
function start(port, ...args) {
  const id = docker("run", "-d", "--rm", "-p", `127.0.0.1::${port}`, ...args);
  return { id, port: Number(docker("port", id, `${port}/tcp`).split(":")[1]) };
}

/** Just enough of the Redis protocol for replies to these commands, in order. */
async function redisClient(port) {
  const socket = connect(port, "127.0.0.1");
  await new Promise((done, fail) => {
    socket.once("connect", done).once("error", fail);
  });
  socket.setNoDelay(true);
  const waiting = [];
  let data = Buffer.alloc(0);
  socket.on("data", (chunk) => {
    data = Buffer.concat([data, chunk]);
    for (;;) {
      const end = data.indexOf("\r\n");
      if (end < 0) return;
      const head = data.subarray(0, end).toString();
      let next = end + 2;
      let value = head.slice(1);
      if (head[0] === "$" && head !== "$-1") {
        const size = Number(value);
        if (data.length < next + size + 2) return;
        value = data.subarray(next, next + size);
        next += size + 2;
      }
      data = data.subarray(next);
      waiting.shift()(value);
    }
  });
  return {
    call: (...args) =>
      new Promise((done) => {
        waiting.push(done);
        socket.write(
          `*${args.length}\r\n` +
            args
              .map((arg) => `$${Buffer.byteLength(arg)}\r\n${arg}\r\n`)
              .join(""),
        );
      }),
    close: () => socket.destroy(),
  };
}

async function measure(name, work, count = 5_000) {
  for (let i = 0; i < 500; i++) await work(i);
  const times = [];
  for (let i = 0; i < count; i++) {
    const begin = performance.now();
    await work(i);
    times.push(performance.now() - begin);
  }
  times.sort((a, b) => a - b);
  const at = (share) => +times[Math.floor(count * share)].toFixed(4);
  console.log(JSON.stringify({ name, medianMs: at(0.5), p99Ms: at(0.99) }));
}

const containers = [];
let redis;
let pool;
try {
  const cache = start(6379, "redis:7-alpine");
  containers.push(cache.id);
  const database = start(
    5432,
    "-e",
    "POSTGRES_PASSWORD=benchmark",
    "postgres:17.7-alpine",
  );
  containers.push(database.id);
  pool = new Pool({
    connectionString: `postgresql://postgres:benchmark@127.0.0.1:${database.port}/postgres`,
    max: 1,
  });
  pool.on("error", () => {});
  for (let tries = 0; ; tries++)
    try {
      await wait(500);
      await pool.query(
        "create unlogged table if not exists hits (key text primary key, count int not null, until timestamptz not null)",
      );
      redis ??= await redisClient(cache.port);
      break;
    } catch (error) {
      if (tries > 40) throw error;
    }

  const counts = new Map();
  await measure("count in process", async (i) => {
    const key = `ip-${i % 100}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  const script =
    "local n=redis.call('INCR',KEYS[1]) if n==1 then redis.call('PEXPIRE',KEYS[1],60000) end return n";
  await measure("count in Redis", (i) =>
    redis.call("EVAL", script, "1", `ip-${i % 100}`),
  );
  await measure("count in PostgreSQL", (i) =>
    pool.query({
      name: "hit",
      text: `insert into hits values ($1, 1, now() + interval '1 minute')
        on conflict (key) do update set
          count = case when hits.until < now() then 1 else hits.count + 1 end,
          until = case when hits.until < now() then excluded.until else hits.until end
        returning count`,
      values: [`ip-${i % 100}`],
    }),
  );

  // Stands in for a stored design file of the same order of size.
  const file = new URL("../bun.lock", import.meta.url);
  const bytes = await readFile(file, "utf8");
  await redis.call("SET", "file", bytes);
  console.log(
    JSON.stringify({ fileKb: Math.round(Buffer.byteLength(bytes) / 1000) }),
  );
  await measure("read the file from disk", () => readFile(file), 2_000);
  await measure(
    "read the file from Redis",
    () => redis.call("GET", "file"),
    2_000,
  );
} finally {
  redis?.close();
  await pool?.end().catch(() => {});
  if (containers.length) docker("stop", "-t", "2", ...containers);
}
