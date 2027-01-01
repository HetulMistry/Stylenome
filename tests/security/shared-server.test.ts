import { mkdtemp, rm, statfs } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import { LocalAccounts } from "../../apps/api/src/auth.js";
import { Library } from "../../apps/api/src/library.js";
import { sharedLimits } from "../../apps/api/src/limits.js";
import { MemoryStore } from "../../apps/api/src/memory.js";
import { aspects } from "@stylenome/dna";
import { siteFixture } from "../site-fixture.js";

vi.mock("node:fs/promises", async (load) => {
  const real = await load<typeof import("node:fs/promises")>();
  return { ...real, statfs: vi.fn(real.statfs) };
});

const origin = "http://127.0.0.1:3000";
const url = "https://93.184.215.14/";
const dna = siteFixture([{ file: "1-1440.jpg", path: "/", width: 1440 }]);
let root: string;
let accounts: LocalAccounts;
let library: Library;
let app: Awaited<ReturnType<typeof createApp>>;
/** The page limit of every scan that started, and what ends those that wait. */
let started: number[];
let finish: (() => void)[];
let held: boolean;
let address = 0;

async function open({
  singleOperator = false,
  limits = {},
  mail,
}: {
  singleOperator?: boolean;
  limits?: Partial<typeof sharedLimits>;
  mail?: () => Promise<void>;
} = {}) {
  accounts = await LocalAccounts.open(join(root, "accounts"), {
    singleOperator,
    limits: { ...sharedLimits, disk: root, ...limits },
    fixtureOnly: false,
    ...(mail ? { mail } : {}),
  });
  library = await Library.open({
    root: join(root, "library"),
    publicUrl: "http://127.0.0.1:4000",
    limits: () => accounts.limits,
    scan: async ({ maxPages }) => {
      started.push(maxPages!);
      if (held) await new Promise<void>((done) => finish.push(done));
      return { dna, shots: [] };
    },
    onError: () => undefined,
  });
  app = await createApp({
    db: new MemoryStore(
      async () => {
        throw new Error("unused");
      },
      () => undefined,
    ),
    enqueue: async () => null,
    ai: {
      id: "fixture",
      capabilities: {
        text: true,
        vision: false,
        embeddings: false,
        structuredOutput: false,
      },
      generate: async () => ({ text: "" }),
    },
    origin,
    auth: { account: accounts },
    library,
  });
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "stylenome-shared-"));
  started = [];
  finish = [];
  held = false;
});
afterEach(async () => {
  held = false;
  for (const done of finish) done();
  library.stopSchedules();
  await library.idle();
  await app.close();
  await rm(root, { recursive: true, force: true });
});

/** Every call has its own address, so that only limits per account count. */
const call = (path: string, cookie = "", payload?: object) =>
  app.inject({
    method: payload ? "POST" : "GET",
    url: `/api/v1${path}`,
    remoteAddress: `10.0.${++address >> 8}.${address & 255}`,
    headers: { cookie, ...(payload ? { origin } : {}) },
    ...(payload ? { payload } : {}),
  });
const signUp = async (name: string) => {
  const response = await call("/auth/register", "", {
    name,
    email: `${name}@example.com`,
    password: "a long password",
  });
  expect(response.statusCode).toBe(201);
  return String(response.headers["set-cookie"]).split(";")[0]!;
};
const scan = (cookie: string, input: object = {}) =>
  call("/library/scans", cookie, { url, ...input });
const refused = async (response: ReturnType<typeof call>) => {
  const { statusCode, json } = await response;
  return [statusCode, json().code];
};

it("asks for a login and keeps page scans with their account", async () => {
  await open();
  const page = { name: "Mine", url: "https://stylenome.test/" };
  expect((await call("/projects", "", page)).statusCode).toBe(401);
  const [owner, other] = [await signUp("ada"), await signUp("bob")];
  const project = (await call("/projects", owner, page)).json();
  expect(project).not.toHaveProperty("userId");
  const run = await call(`/projects/${project.id}/scans`, owner, {
    mode: "single-page",
  });
  for (const path of [
    `/projects/${project.id}`,
    `/projects/${project.id}/scans`,
    `/scans/${run.json().id}`,
  ]) {
    expect((await call(path)).statusCode, path).toBe(401);
    expect((await call(path, other)).statusCode, path).toBe(404);
    expect((await call(path, owner)).statusCode, path).toBe(200);
  }
  expect((await call("/projects", other)).json()).toEqual([]);
  expect((await call("/projects", owner)).json()).toHaveLength(1);
  const session = (await call("/auth/session", owner)).json();
  expect(session.maxPages).toBe(30);
  expect(session).not.toHaveProperty("full");
});

it("runs two scans at once, one for each account, and shows who is next", async () => {
  await open({ limits: { scansInLine: 4 } });
  held = true;
  const people = [];
  for (const name of ["ada", "bob", "cleo", "dan", "eve"])
    people.push(await signUp(name));
  const [ada, bob, cleo, dan, eve] = people as [string, ...string[]];
  // Without a number the scan asks for every page, which is capped here.
  expect((await scan(ada)).statusCode).toBe(202);
  expect(await refused(scan(ada))).toEqual([429, "SCAN_LIMIT"]);
  await scan(bob!, { maxPages: 6 });
  // Both start together, so either can come first.
  await vi.waitFor(
    () => expect(new Set(started)).toEqual(new Set([30, 6])),
    4_000,
  );
  await scan(cleo!);
  await scan(dan!);
  expect(library.overview()).toMatchObject({
    running: 2,
    queued: 2,
    failed: 0,
  });
  const ahead = async (cookie: string) =>
    (await call("/library", cookie)).json()[0].ahead;
  expect([await ahead(cleo!), await ahead(dan!)]).toEqual([0, 1]);
  expect(await refused(scan(eve!))).toEqual([503, "SERVER_BUSY"]);
  finish[0]!();
  await vi.waitFor(() => expect(started).toHaveLength(3), 4_000);
  expect(await ahead(dan!)).toBe(0);
});

it("shares the daily allowance between scheduled and manual website scans", async () => {
  await open();
  const ada = await signUp("ada");
  const { id } = (await scan(ada)).json();
  await library.idle();
  await call(`/library/${id}/schedule`, ada, { every: "day" });
  const tomorrow = Date.now() + 86_401_000;
  await library.runDue(tomorrow);
  await library.idle();
  expect(started).toHaveLength(2);
  for (let i = 2; i < 10; i++) {
    expect((await scan(ada)).statusCode).toBe(202);
    await library.idle();
  }
  expect(await refused(scan(ada))).toEqual([429, "DAILY_LIMIT"]);
  await library.runDue(tomorrow + 86_400_000);
  await library.idle();
  expect(started).toHaveLength(10);
});

it("leaves a scheduled scan due while disk space is low", async () => {
  await open();
  const ada = await signUp("ada");
  const { id } = (await scan(ada)).json();
  await library.idle();
  await call(`/library/${id}/schedule`, ada, { every: "day" });
  const tomorrow = Date.now() + 86_401_000;
  vi.mocked(statfs).mockResolvedValueOnce({
    bavail: 100000,
    bsize: 4096,
  } as Awaited<ReturnType<typeof statfs>>);
  await library.runDue(tomorrow);
  await library.idle();
  expect(started).toHaveLength(1);
  await library.runDue(tomorrow);
  await library.idle();
  expect(started).toHaveLength(2);
});

it("counts ten website scans a day, and only those that start", async () => {
  await open();
  const [ada, bob] = [await signUp("ada"), await signUp("bob")];
  held = true;
  const { id } = (await scan(ada)).json();
  for (let i = 0; i < 12; i++)
    expect(await refused(scan(ada))).toEqual([429, "SCAN_LIMIT"]);
  // The answer to a new scan arrives before the scan itself starts.
  await vi.waitFor(() => expect(finish).toHaveLength(1), 4_000);
  held = false;
  finish[0]!();
  await library.idle();
  for (let i = 0; i < 9; i++) {
    expect((await call(`/library/${id}/rescan`, ada, {})).statusCode).toBe(202);
    await library.idle();
  }
  // Deleting the design does not bring the scans back.
  await call(`/library/${id}/delete`, ada, {});
  const last = await scan(ada);
  expect(last.statusCode).toBe(429);
  expect(last.json()).toMatchObject({
    code: "DAILY_LIMIT",
    message:
      "You have used your 10 website scans for today. You can start more in 24 hours.",
  });
  expect((await scan(bob)).statusCode).toBe(202);
});

it("limits what an account keeps and repeats", async () => {
  await open({ limits: { designsEach: 2, repeatsEach: 1 } });
  const ada = await signUp("ada");
  const ids = [];
  for (let i = 0; i < 2; i++) {
    ids.push((await scan(ada)).json().id as string);
    await library.idle();
  }
  expect(await refused(scan(ada))).toEqual([409, "DESIGN_LIMIT"]);
  const mix = {
    name: "Mix",
    sources: Object.fromEntries(aspects.map((aspect) => [aspect, ids[0]])),
  };
  expect(await refused(call("/library/mashups", ada, mix))).toEqual([
    409,
    "DESIGN_LIMIT",
  ]);
  const repeat = (id: string, every: string | null) =>
    call(`/library/${id}/schedule`, ada, { every });
  expect((await repeat(ids[0]!, "day")).statusCode).toBe(200);
  expect(await refused(repeat(ids[1]!, "day"))).toEqual([409, "REPEAT_LIMIT"]);
  // A repeated scan can change its rhythm, and stopping it makes room.
  expect((await repeat(ids[0]!, "week")).statusCode).toBe(200);
  // Parallel requests cannot pass the limit together.
  await call(`/library/${ids[1]}/delete`, ada, {});
  const mixes = await Promise.all(
    [1, 2, 3].map(() => call("/library/mashups", ada, mix)),
  );
  expect(mixes.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
  await call(
    `/library/${mixes.find((r) => r.statusCode === 201)!.json().id}/delete`,
    ada,
    {},
  );
  ids[1] = (await scan(ada)).json().id;
  await library.idle();
  await repeat(ids[0]!, null);
  expect((await repeat(ids[1]!, "day")).statusCode).toBe(200);
  await call(`/library/${ids[0]}/delete`, ada, {});
  expect((await scan(ada)).statusCode).toBe(202);
});

it("refuses scans before the disk is full", async () => {
  await open();
  const ada = await signUp("ada");
  vi.mocked(statfs).mockResolvedValueOnce({
    bavail: 500_000,
    bsize: 4096,
  } as Awaited<ReturnType<typeof statfs>>);
  expect(await refused(scan(ada))).toEqual([503, "SERVER_FULL"]);
  expect((await scan(ada)).statusCode).toBe(202);
});

it("keeps the limits and the accounts when sign-up closes again", async () => {
  await open();
  const ada = await signUp("ada");
  const bob = await signUp("bob");
  await app.close();
  await open({ singleOperator: true });
  const session = (await call("/auth/session", bob)).json();
  expect(session).toMatchObject({
    email: "bob@example.com",
    full: true,
    maxPages: 30,
  });
  expect(
    await refused(
      call("/auth/register", "", {
        name: "Cleo",
        email: "cleo@example.com",
        password: "a long password",
      }),
    ),
  ).toEqual([409, "ACCOUNT_LIMIT"]);
  await scan(ada);
  await library.idle();
  expect(started).toEqual([30]);
});

it("gives shared links the AI only while a server has one account", async () => {
  await open({ singleOperator: true });
  const ada = await signUp("ada");
  expect((await call("/auth/session", ada)).json()).not.toHaveProperty(
    "maxPages",
  );
  const { id } = (await scan(ada, { maxPages: 500 })).json();
  await library.idle();
  expect(started).toEqual([500]);
  const { mcp } = (await call(`/library/${id}/share`, ada, {})).json();
  const tools = async () => {
    const response = await app.inject({
      method: "POST",
      url: new URL(mcp).pathname,
      headers: { accept: "application/json, text/event-stream" },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
    });
    expect(response.statusCode).toBe(200);
    return response.body;
  };
  expect(await tools()).toContain("ask_design");
  await app.close();
  await open();
  expect(await tools()).toContain("get_tokens");
  expect(await tools()).not.toContain("ask_design");
});

it("counts new pages and their scans", async () => {
  await open();
  const ada = await signUp("ada");
  const page = { name: "Mine", url: "https://stylenome.test/" };
  let id = "";
  for (let i = 0; i < 30; i++)
    id = (await call("/projects", ada, page)).json().id;
  expect(await refused(call("/projects", ada, page))).toEqual([
    429,
    "DAILY_LIMIT",
  ]);
  const run = () => call(`/projects/${id}/scans`, ada, { mode: "single-page" });
  for (let i = 0; i < 30; i++) expect((await run()).statusCode).toBe(202);
  expect(await refused(run())).toEqual([429, "DAILY_LIMIT"]);
});

it("limits how many emails one address can cause", async () => {
  const sent = vi.fn(async () => undefined);
  await open({ mail: sent });
  const register = (i: number, remoteAddress: string) =>
    app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      remoteAddress,
      headers: { origin },
      payload: { name: "Someone", email: `person${i}@example.com` },
    });
  for (let i = 0; i < 10; i++)
    expect((await register(i, "192.0.2.1")).statusCode).toBe(202);
  expect((await register(10, "192.0.2.1")).statusCode).toBe(429);
  expect((await register(11, "192.0.2.2")).statusCode).toBe(202);
  expect(sent).toHaveBeenCalledTimes(11);
});
