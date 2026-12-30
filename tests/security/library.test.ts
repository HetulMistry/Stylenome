import { mkdtemp, rm, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { comparisonSchema } from "@stylenome/contracts";
import { composePreview } from "../../apps/web/app/dashboard/mashup-directions.js";
import { createApp } from "../../apps/api/src/app.js";
import { LocalAccounts } from "../../apps/api/src/auth.js";
import { Library } from "../../apps/api/src/library.js";
import { MemoryStore } from "../../apps/api/src/memory.js";
import { siteFixture } from "../site-fixture.js";

const origin = "http://127.0.0.1:3000";
const dna = siteFixture([{ file: "1-1440.jpg", path: "/", width: 1440 }]);

const logo = "brand-123456789012345678901234.png";
dna.brand = {
  assets: [
    {
      kind: "logo",
      url: "https://example.com/logo.svg",
      file: logo,
      alt: "Logo",
      width: 100,
      height: 50,
      page: "/",
    },
  ],
};
let answer = "";
let modelCalls = 0;
let root: string;
let accounts: LocalAccounts;
let library: Library;
let app: Awaited<ReturnType<typeof createApp>>;

const openLibrary = () =>
  Library.open({
    root: join(root, "library"),
    publicUrl: "http://127.0.0.1:4000",
    scan: async () => ({
      dna,
      brandFiles: [{ file: logo, bytes: Buffer.from("fixture-image") }],
      shots: [{ file: "1-1440.jpg", bytes: Buffer.from("jpeg") }],
    }),
    onError: () => undefined,
  });

const openApp = () =>
  createApp({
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
      async generate({ prompt }) {
        modelCalls++;
        expect(prompt).not.toContain("https://93.184.215.14/");
        return { text: answer };
      },
    },
    origin,
    auth: { account: accounts },
    library,
  });

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "stylenome-library-"));
  library = await openLibrary();
  accounts = await LocalAccounts.open(root);
  app = await openApp();
});
afterAll(async () => {
  await app.close();
  await rm(root, { recursive: true, force: true });
});

const call = (path: string, cookie = "", payload?: object, from = origin) =>
  app.inject({
    method: payload ? "POST" : "GET",
    url: `/api/v1${path}`,
    headers: { cookie, ...(payload ? { origin: from } : {}) },
    ...(payload ? { payload } : {}),
  });
const signUp = async (email: string) => {
  const response = await call("/auth/register", "", {
    name: email,
    email,
    password: "test-password",
  });
  return String(response.headers["set-cookie"]).split(";")[0]!;
};

it("keeps each account's designs private until their owner shares them", async () => {
  const owner = await signUp("owner@example.com");
  const other = await signUp("other@example.com");

  expect((await call("/library")).statusCode).toBe(401);
  expect(
    (await call("/library/scans", owner, { url: "http://127.0.0.1/" }))
      .statusCode,
  ).toBe(400);
  expect(
    (
      await call(
        "/library/scans",
        owner,
        { url: "https://93.184.215.14/" },
        "http://127.0.0.1:9999",
      )
    ).statusCode,
  ).toBe(403);

  // A public address literal needs no DNS lookup.
  const started = await call("/library/scans", owner, {
    url: "https://93.184.215.14/",
  });
  expect(started.statusCode).toBe(202);
  const { id } = started.json();
  await library.idle();

  const [item] = (await call("/library", owner)).json();
  expect(item).toMatchObject({ id, status: "completed", saved: false });
  expect((await call("/library", other)).json()).toEqual([]);
  for (const path of [`/library/${id}`])
    expect((await call(path, other)).statusCode).toBe(404);
  expect((await call(`/library/${id}/delete`, other, {})).statusCode).toBe(404);

  for (const file of [
    "brand-kit.zip",
    "figma-tokens.zip",
    "penpot-tokens.json",
    "storybook.zip",
    "tokens.json",
    "tokens.css",
  ]) {
    const path = "/library/" + id + "/" + file;
    expect((await call(path)).statusCode).toBe(401);
    expect((await call(path, other)).statusCode).toBe(404);
    const response = await call(path, owner);
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-disposition"]).toContain(file);
    if (file === "brand-kit.zip") {
      expect(response.rawPayload.readUInt32LE()).toBe(0x04034b50);
      for (const text of [
        "fixture-image",
        "manifest.json",
        "tokens.json",
        "tokens.css",
        "https://example.com/logo.svg",
      ])
        expect(response.body).toContain(text);
    } else if (file.endsWith(".zip"))
      expect(response.rawPayload.readUInt32LE()).toBe(0x04034b50);
    else if (file === "penpot-tokens.json")
      expect(response.json().Base.space.gap.$type).toBe("spacing");
    else if (file === "tokens.css")
      expect(response.body).toContain("--space-gap:");
    else
      expect(response.json().space.gap.$value).toEqual({
        value: dna.spacing.gap,
        unit: "px",
      });
  }
  // The id alone opens nothing: not for a visitor, not for another account.
  for (const path of [
    `/dna/${id}/DESIGN.md`,
    `/dna/${id}/GUIDELINES.md`,
    `/dna/${id}/DEVELOPER.md`,
    `/dna/${id}/CONTENT.md`,
    `/dna/${id}/motion/replay.html`,
    `/dna/${id}/shots/1-1440.jpg`,
    `/dna/${id}/previous/shots/1-1440.jpg`,
    `/library/${id}/compare?with=previous`,
  ]) {
    expect((await call(path)).statusCode, path).toBe(401);
    expect((await call(path, other)).statusCode, path).toBe(404);
  }
  expect((await call(`/dna/${id}/mcp`, owner)).statusCode).toBe(400);
  const own = await call(`/dna/${id}/DESIGN.md`, owner);
  expect(own.statusCode).toBe(200);
  expect(own.headers["cache-control"]).toBe("private, no-store");
  expect((await call(`/dna/${id}/shots/1-1440.jpg`, owner)).body).toBe("jpeg");

  const weekly = { every: "week" };
  const schedule = `/library/${id}/schedule`;
  expect((await call(schedule, "", weekly)).statusCode).toBe(401);
  expect((await call(schedule, other, weekly)).statusCode).toBe(404);
  expect((await call(schedule, owner, { every: "hour" })).statusCode).toBe(400);
  expect((await call(schedule, owner, weekly)).json().schedule.every).toBe(
    "week",
  );
  expect(
    (await call(schedule, owner, { every: null })).json().schedule,
  ).toBeNull();

  for (const action of ["share", "share/revoke"]) {
    const path = `/library/${id}/${action}`;
    expect((await call(path, "", {})).statusCode).toBe(401);
    expect((await call(path, other, {})).statusCode).toBe(404);
    expect(
      (await call(path, owner, {}, "http://127.0.0.1:9999")).statusCode,
    ).toBe(403);
  }
  expect(item.share).toBeNull();
  const created = await call(`/library/${id}/share`, owner, {});
  expect(created.headers["cache-control"]).toBe("private, no-store");
  const link = created.json();
  for (const path of ["/library", `/library/${id}`]) {
    const response = await call(path, owner);
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(response.body).toContain(link.link);
  }
  expect((await call(`/library/${id}/share`, owner, {})).json()).toEqual(link);
  expect(link.link).not.toContain(id);
  const sharedPath = new URL(link.link).pathname.replace(
    /^\/api\/v1(.*)\/DESIGN\.md$/,
    "$1",
  );
  const shared = await call(`${sharedPath}/CLAUDE.md`);
  expect(shared.statusCode).toBe(200);
  expect(shared.headers["cache-control"]).toBe("private, no-store");
  // The screenshots it lists have to open for the same reader.
  expect(shared.body).toContain(`${sharedPath}/shots/1-1440.jpg`);
  expect(shared.body).not.toContain(id);
  expect(shared.headers["content-type"]).toContain("text/markdown");
  expect(shared.body).toContain("# Design DNA: Source");
  expect((await call(`${sharedPath}/shots/1-1440.jpg`)).body).toBe("jpeg");
  const people = await call(`${sharedPath}/preview.html`);
  expect(people.statusCode).toBe(200);
  expect(people.headers["content-type"]).toContain("text/html");
  expect(people.body).not.toContain(id);
  // A leftover file from an earlier capture is outside the shared design.
  await writeFile(join(root, "library", id, "2-1440.jpg"), "old");
  for (const file of ["2-1440.jpg", "item.json", "..%2F..%2Faccounts.json"])
    expect((await call(`${sharedPath}/shots/${file}`)).statusCode).toBe(404);
  expect((await call(`/share/${id}/DESIGN.md`)).statusCode).toBe(400);

  const rescan = (cookie: string, from = origin) =>
    call(`/library/${id}/rescan`, cookie, {}, from);
  expect((await rescan(owner, "http://127.0.0.1:9999")).statusCode).toBe(403);
  expect((await rescan(other)).statusCode).toBe(404);
  expect((await rescan(owner)).statusCode).toBe(202);
  await library.idle();

  await call(`/library/${id}`, owner, { saved: true, name: "Kept" });
  const reopened = await openLibrary();
  expect(reopened.markdown(id)).toContain("# Design DNA");
  const token = sharedPath.split("/").at(-1)!;
  expect(reopened.shared(token)).toBe(id);

  // Revoking stops every address of the link, also after a restart, and
  // sharing again does not bring the old one back.
  await call(`/library/${id}/share/revoke`, owner, {});
  for (const file of ["DESIGN.md", "preview.html", "shots/1-1440.jpg", "mcp"])
    expect((await call(`${sharedPath}/${file}`)).statusCode, file).toBe(404);
  expect(() => reopened.shared("x")).toThrow("not found");
  await expect(
    openLibrary().then((library) => library.shared(token)),
  ).rejects.toThrow("not found");
  const renewed = (await call(`/library/${id}/share`, owner, {})).json();
  expect(renewed.link).not.toBe(link.link);
  expect((await call(`${sharedPath}/DESIGN.md`)).statusCode).toBe(404);

  const sources = Object.fromEntries(
    [
      "color",
      "typography",
      "spacing",
      "shape",
      "components",
      "motion",
      "responsive",
      "voice",
    ].map((aspect) => [aspect, id]),
  );
  expect(
    (await call("/library/mashups", other, { name: "Mine", sources }))
      .statusCode,
  ).toBe(404);
  const mixed = await call("/library/mashups", owner, {
    name: "Mine",
    sources,
    accent: "#ff5500",
  });
  expect(mixed.statusCode).toBe(201);
  expect(
    (await call("/library/" + mixed.json().id + "/brand-kit.zip", owner))
      .statusCode,
  ).toBe(404);
  const detail = (await call(`/library/${mixed.json().id}`, owner)).json();
  expect(detail.provenance.color).toBe("Kept");
  expect(detail.markdown).toContain("--color-accent: #ff5500;");

  const draft = { name: "Manual", sources, accent: "#335577", hueShift: 15 };
  const candidates = [id, mixed.json().id];
  const request = {
    draft,
    candidates,
    mode: "edit",
    prompt: "Square corners, no motion and switch type",
  };
  const suggest = "/library/mashups/suggest";
  const preview = "/library/mashups/preview";
  expect((await call(suggest, other, request)).statusCode).toBe(404);
  expect((await call(preview, other, draft)).statusCode).toBe(404);
  expect(
    (await call("/library/mashups/sources", other, { ids: candidates }))
      .statusCode,
  ).toBe(404);
  const tokens = (
    await call("/library/mashups/sources", owner, { ids: candidates })
  ).json();
  expect(Object.keys(tokens)).toEqual(candidates);
  expect(modelCalls).toBe(0);
  answer = JSON.stringify({
    reason: "Use the second typeface",
    sources: { typography: 1 },
    radius: 0,
    duration: 0,
    gap: 8,
  });
  const proposed = await call(suggest, owner, request);
  expect(proposed.statusCode).toBe(200);
  const next = proposed.json().draft;
  expect(next).toMatchObject({
    ...draft,
    sources: { ...sources, typography: candidates[1] },
    radius: 0,
    gap: 8,
    duration: 0,
  });
  for (const mix of [
    next,
    {
      ...next,
      accent: undefined,
      hueShift: -130,
      sources: { ...next.sources, color: candidates[1] },
    },
  ]) {
    expect(composePreview(tokens, mix)).toEqual(
      (await call(preview, owner, mix)).json(),
    );
  }
  expect((await call(preview, owner, next)).json()).toMatchObject({
    colors: { accent: draft.accent },
    radius: 0,
    gap: 8,
    duration: 0,
  });
  expect((await call("/library", owner)).json()).toHaveLength(2);
  for (const invalid of [
    "not JSON",
    '{"reason":"oops","sources":{"color":2}}',
    '{"reason":"oops","gap":999}',
  ]) {
    answer = invalid;
    expect((await call(suggest, owner, request)).statusCode).toBe(502);
  }
  answer = JSON.stringify({
    name: "Initial",
    sources: Object.fromEntries(Object.keys(sources).map((k, i) => [k, i % 2])),
    reason: "Balance the two sources.",
  });
  expect(
    (await call(suggest, owner, { draft, candidates, mode: "initial" })).json()
      .draft.name,
  ).toBe("Initial");
  const initial = JSON.parse(answer);
  answer = JSON.stringify(
    Array.from({ length: 5 }, (_, i) => ({
      ...initial,
      name: "Mix " + i,
      gap: 10 + i,
    })),
  );
  const batch = await call(suggest, owner, {
    draft,
    candidates,
    mode: "suggest",
  });
  expect(
    batch.json().directions.map((d: { origin: string }) => d.origin),
  ).toEqual(Array(5).fill("ai"));
  answer = JSON.stringify([
    initial,
    initial,
    { ...initial, name: "Duplicate" },
    { sources: { color: 5000 } },
  ]);
  const partial = (
    await call(suggest, owner, { draft, candidates, mode: "suggest" })
  ).json();
  expect(partial.directions).toHaveLength(5);
  expect(
    partial.directions.filter((d: { origin: string }) => d.origin === "ai"),
  ).toHaveLength(1);
  expect(partial.notice).toContain("The model gave 1 usable design.");
  // Unusable answers get one more try, and then the reason reaches the person.
  answer = "no JSON here";
  const before = modelCalls;
  const measured = (
    await call(suggest, owner, { draft, candidates, mode: "suggest" })
  ).json();
  expect(modelCalls - before).toBe(2);
  expect(measured.directions).toHaveLength(5);
  expect(measured.notice).toContain("measured in your designs");

  // A sample page is private too, and cannot reach the app it is shown in.
  const page = `/dna/${id}/preview.html`;
  expect((await call(page)).statusCode).toBe(401);
  expect((await call(page, other)).statusCode).toBe(404);
  expect((await call(`${page}?theme=neon`, owner)).statusCode).toBe(400);
  const sample = await call(`${page}?theme=dark`, owner);
  expect(sample.statusCode).toBe(200);
  expect(sample.headers["content-security-policy"]).toMatch(
    /^sandbox allow-scripts; default-src 'none'/,
  );
  expect((await call("/library/mashups/page", other, draft)).statusCode).toBe(
    404,
  );
  expect(
    (await call("/library/mashups/page", owner, draft)).json().html,
  ).toContain("--color-accent: #335577");
  expect((await call("/library", owner)).json()).toHaveLength(2);
  const saved = await call("/library/mashups", owner, next);
  const markdown = (await call(`/library/${saved.json().id}`, owner)).json()
    .markdown;
  expect(markdown).toContain("--gap: 8px");
  expect(markdown).toContain("--duration: 0ms");
  expect(markdown).toContain("--radius-control: 0px");
  expect((await call(`/library/${id}/delete`, owner, {})).statusCode).toBe(200);
  expect((await call(`/dna/${id}/DESIGN.md`, owner)).statusCode).toBe(404);
  expect((await call(new URL(renewed.link).pathname.slice(7))).statusCode).toBe(
    404,
  );
});

it("deletes an account with all it saved and nothing of anyone else", async () => {
  // A fresh app, because one answers only 120 requests a minute.
  await app.close();
  app = await openApp();
  const open = async (email: string) =>
    (await accounts.register({
      email,
      name: email,
      password: "test-password",
    }))!.split(";")[0]!;
  const leaving = await open("leaving@example.com");
  const staying = await open("staying@example.com");
  const scan = async (cookie: string) =>
    (
      await call("/library/scans", cookie, { url: "https://93.184.215.14/" })
    ).json().id;
  const [gone, kept] = [await scan(leaving), await scan(staying)];
  await library.idle();
  await call("/bookmarks", leaving, { url: "https://example.com/saved" });
  const share = (await call(`/library/${gone}/share`, leaving, {})).json();
  const shared = new URL(share.link).pathname.replace("/api/v1", "");
  expect((await call(shared)).statusCode).toBe(200);

  const proof = { password: "test-password" };
  expect((await call("/auth/delete", "", proof)).statusCode).toBe(401);
  expect(
    (await call("/auth/delete", leaving, { password: "wrong-password" }))
      .statusCode,
  ).toBe(401);
  expect(
    (await call("/auth/delete", leaving, proof, "https://other.test"))
      .statusCode,
  ).toBe(403);
  expect((await call(shared)).statusCode).toBe(200);

  const { id: user } = await accounts.require(leaving);
  expect(await library.bookmarks(user)).toHaveLength(1);
  const deleted = await call("/auth/delete", leaving, proof);
  expect(deleted.statusCode).toBe(200);
  expect(deleted.headers["set-cookie"]).toContain("Max-Age=0");
  expect((await call("/library", leaving)).statusCode).toBe(401);
  expect((await call(shared)).statusCode).toBe(404);
  expect(await readdir(join(root, "library"))).not.toContain(gone);
  expect(await library.bookmarks(user)).toHaveLength(0);
  expect((await call("/library", staying)).json()).toMatchObject([
    { id: kept },
  ]);
  // The address is free again, and starts from nothing.
  const again = await open("leaving@example.com");
  for (const path of ["/library", "/bookmarks"])
    expect((await call(path, again)).json()).toEqual([]);
});

it("keeps one account's single-page scans from another", async () => {
  const owner = await signUp("pages@example.com");
  const other = await signUp("reader@example.com");
  const input = { name: "Mine", url: "https://stylenome.test/" };
  const { id } = (await call("/projects", owner, input)).json();
  const scan = (
    await call(`/projects/${id}/scans`, owner, { mode: "single-page" })
  ).json();
  const list = async (cookie: string) =>
    (await call("/projects", cookie)).json().map((p: { id: string }) => p.id);
  expect(await list(owner)).toEqual([id]);
  expect(await list(other)).toEqual([]);
  for (const path of [
    `/projects/${id}`,
    `/projects/${id}/scans`,
    `/scans/${scan.id}`,
  ]) {
    const response = await call(path, owner);
    expect(response.statusCode, path).toBe(200);
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect((await call(path, other)).statusCode, path).toBe(404);
  }
  expect((await call(`/scans/${scan.id}`)).statusCode).toBe(404);
  // Without a login there is no owner, so the random id still opens it.
  const open = (await call("/projects", "", input)).json();
  expect((await call(`/projects/${open.id}`)).statusCode).toBe(200);
  expect(await list(other)).toEqual([]);
});

it("denies saved files and mutations after global logout without changing share permissions", async () => {
  const owner = await signUp("sessions@example.com");
  const { id } = (
    await call("/library/scans", owner, { url: "https://93.184.215.14/" })
  ).json();
  await library.idle();
  const share = (await call(`/library/${id}/share`, owner, {})).json();
  const sharedPath = new URL(share.link).pathname.slice("/api/v1".length);
  expect((await call("/auth/logout-all", owner, {})).statusCode).toBe(200);
  for (const path of [
    "/library",
    "/bookmarks",
    `/library/${id}`,
    `/library/${id}/brand-kit.zip`,
    `/dna/${id}/DESIGN.md`,
    `/dna/${id}/shots/1-1440.jpg`,
  ])
    expect((await call(path, owner)).statusCode, path).toBe(401);
  for (const action of ["delete", "share", "share/revoke", "rescan"])
    expect(
      (await call(`/library/${id}/${action}`, owner, {})).statusCode,
      action,
    ).toBe(401);
  expect((await call(sharedPath)).statusCode).toBe(200);
});

it("compares a scan with the result its rescan replaced", async () => {
  const user = "3f0c1d7e-5b2a-4a51-9d0e-2f6c8a1b4e90";
  let attempt = 0;
  const open = () =>
    Library.open({
      root: join(root, "drift"),
      publicUrl: "http://127.0.0.1:4000",
      scan: async () => {
        attempt++;
        if (attempt === 3) throw new Error("Site down");
        const result = structuredClone(dna);
        result.capturedAt = `2026-01-0${attempt}T00:00:00.000Z`;
        result.spacing.gap = attempt * 8;
        return {
          dna: result,
          shots: [{ file: "1-1440.jpg", bytes: Buffer.from(`v${attempt}`) }],
        };
      },
      onError: () => undefined,
    });
  const store = await open();
  const first = await store.createScan(user, "https://example.com/", 1);
  await store.idle();
  expect(store.detail(user, first.id).previousAt).toBeNull();
  await expect(store.compare(user, first.id, "previous")).rejects.toThrow(
    "no earlier result",
  );
  await store.rescan(user, first.id);
  await store.idle();

  const check = async (library: Library) => {
    const report = comparisonSchema.parse(
      await library.compare(user, first.id, "previous"),
    );
    expect(report.changes).toEqual([
      expect.objectContaining({
        group: "Spacing",
        token: "gap",
        before: "8px",
        after: "16px",
        drift: true,
      }),
    ]);
    expect(report.before.capturedAt).toContain("2026-01-01");
    expect(report.before.screenshots[0]?.url).toContain("/previous/shots/");
    const image = async (version?: string) =>
      String(await library.screenshot(first.id, "1-1440.jpg", version));
    expect([await image("previous"), await image()]).toEqual(["v1", "v2"]);
  };
  await check(store);
  await store.rescan(user, first.id);
  await store.idle();
  await check(store);
  await check(await open());

  const second = await store.createScan(user, "https://example.com/", 1);
  await store.idle();
  expect(
    (await store.compare(user, second.id, first.id)).changes[0],
  ).toMatchObject({ before: "16px", after: "32px" });
  await expect(store.compare(user, second.id, second.id)).rejects.toThrow(
    "two different",
  );
  await expect(
    store.compare("someone-else", second.id, first.id),
  ).rejects.toThrow("not found");
});

it("repeats a scan on schedule and keeps its latest versions", async () => {
  const user = "3f0c1d7e-5b2a-4a51-9d0e-2f6c8a1b4e90";
  const day = 24 * 60 * 60_000;
  let attempt = 0;
  let briefs = 0;
  const open = () =>
    Library.open({
      root: join(root, "schedule"),
      publicUrl: "http://127.0.0.1:4000",
      scan: async () => {
        const result = structuredClone(dna);
        result.capturedAt = new Date(
          Date.UTC(2026, 0, ++attempt),
        ).toISOString();
        result.spacing.gap = attempt * 8;
        return {
          dna: result,
          shots: [{ file: "1-1440.jpg", bytes: Buffer.from(`v${attempt}`) }],
        };
      },
      brief: async () => {
        briefs++;
        return { model: "m", writtenAt: "", sections: [], skipped: [] };
      },
      onError: () => undefined,
    });
  let store = await open();
  const { id } = await store.createScan(user, "https://example.com/", 1);
  await store.idle();
  await store.schedule(user, id, "day");
  await store.runDue();
  await store.idle();
  expect(attempt).toBe(1);

  // Three days off count as one missed scan.
  let now = Date.now() + 3 * day + 1000;
  await store.runDue(now);
  await store.runDue(now);
  await store.idle();
  expect(attempt).toBe(2);
  const { schedule, changes } = store.detail(user, id);
  expect(Date.parse(schedule!.nextAt)).toBeGreaterThan(now);
  expect(Date.parse(schedule!.nextAt)).toBeLessThanOrEqual(now + day);
  expect(changes).toMatchObject({ tokens: 1 });

  store = await open();
  for (let i = 0; i < 11; i++) {
    await store.runDue((now += day));
    await store.idle();
  }
  expect(attempt).toBe(13);
  expect(briefs).toBe(1);
  store = await open();
  const { versions } = store.detail(user, id);
  expect(versions.map(({ capturedAt }) => capturedAt.slice(8, 10))).toEqual([
    "12",
    "11",
    "10",
    "09",
    "08",
    "07",
    "06",
    "05",
    "04",
  ]);
  expect(await readdir(join(root, "schedule", id, "results"))).toHaveLength(10);
  const oldest = versions.at(-1)!.id;
  const report = await store.compare(user, id, oldest);
  expect(report.changes[0]).toMatchObject({ before: "32px", after: "104px" });
  expect(report.before.screenshots[0]?.url).toContain(`/${oldest}/shots/`);
  expect(String(await store.screenshot(id, "1-1440.jpg", oldest))).toBe("v4");

  await store.schedule(user, id, null);
  await store.runDue(now + 30 * day);
  await store.idle();
  expect(attempt).toBe(13);
});

it("saves the website text when asked and keeps it if the crawl stops", async () => {
  const withText = await Library.open({
    root: join(root, "text"),
    publicUrl: "http://127.0.0.1:4000",
    scan: async () => ({ dna, shots: [] }),
    scrape: async ({ onPage }) => {
      await onPage(
        {
          url: "https://example.com/",
          status: 200,
          title: "Home",
          language: "en",
          lines: ["Every word"],
          attributes: [],
          meta: [],
          structured: [],
          links: [],
          recorded: [],
          canvases: 0,
          images: 0,
        },
        { server: "", rendered: "" },
      );
      throw new Error("Connection lost");
    },
    onError: () => undefined,
  });
  const user = "3f0c1d7e-5b2a-4a51-9d0e-2f6c8a1b4e90";
  const { id } = await withText.createScan(
    user,
    "https://example.com/",
    1,
    true,
  );
  await withText.idle();

  expect(withText.detail(user, id).content).toContain(`/dna/${id}/CONTENT.md`);
  const text = String(await withText.content(id));
  expect(text).toContain("Every word");
  expect(text).toContain("stopped early");
});

it("returns a job immediately and exposes indexing progress until the design is ready", async () => {
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const owner = "3f0c1d7e-5b2a-4a51-9d0e-2f6c8a1b4e90";
  const jobs = await Library.open({
    root: join(root, "indexing"),
    publicUrl: origin,
    scan: async ({ progress }) => {
      progress({
        step: "Reading /two",
        scanned: 1,
        total: 5000,
        discovered: 2,
        recent: ["/"],
      });
      started.resolve();
      await finish.promise;
      return { dna, shots: [] };
    },
    onError: () => undefined,
  });
  const job = await jobs.createScan(owner, "https://example.com/", 5000);
  expect(job.status).toBe("queued");
  await started.promise;
  try {
    const detail = jobs.detail(owner, job.id);
    expect(detail).toMatchObject({
      status: "scanning",
      markdown: null,
      progress: { scanned: 1, discovered: 2, recent: ["/"] },
    });
    expect(jobs.list(owner)[0]?.progress).toEqual(detail.progress);
    expect(() => jobs.detail("another user", job.id)).toThrow("not found");
  } finally {
    finish.resolve();
    await jobs.idle();
  }
  expect(jobs.detail(owner, job.id)).toMatchObject({
    status: "completed",
    progress: null,
  });
  expect(jobs.detail(owner, job.id).markdown).toContain("Design DNA");
});

it("downloads an older scan without requiring a new crawl", async () => {
  const legacy = structuredClone(dna);
  delete legacy.brand;
  const store = await Library.open({
    root: join(root, "legacy"),
    publicUrl: origin,
    scan: async () => ({
      dna: legacy,
      shots: [{ file: "1-1440.jpg", bytes: Buffer.from("legacy-preview") }],
    }),
    onError: () => undefined,
  });
  const user = "3f0c1d7e-5b2a-4a51-9d0e-2f6c8a1b4e90";
  const { id } = await store.createScan(user, "https://example.com/", 1);
  await store.idle();
  const kit = await store.downloadKit(user, id);
  for (const name of [
    "tokens.css",
    "tokens.json",
    "manifest.json",
    "preview.jpg",
    "legacy-preview",
  ])
    expect(kit.includes(name)).toBe(true);
  await expect(store.downloadKit("someone-else", id)).rejects.toThrow(
    "not found",
  );
});
it("rescans in place and keeps the earlier result if the rescan fails", async () => {
  let attempt = 0;
  const pages: number[] = [];
  const open = () =>
    Library.open({
      root: join(root, "rescan"),
      publicUrl: "http://127.0.0.1:4000",
      scan: async ({ maxPages }) => {
        pages.push(maxPages);
        if (++attempt === 2) throw new Error("Site down");
        return {
          dna,
          shots: [{ file: "1-1440.jpg", bytes: Buffer.from(`v${attempt}`) }],
        };
      },
      onError: () => undefined,
    });
  const library = await open();
  const user = "3f0c1d7e-5b2a-4a51-9d0e-2f6c8a1b4e90";
  const { id } = await library.createScan(user, "https://example.com/", 6);
  await library.idle();
  await library.update(user, id, { name: "Kept", saved: true });

  const queued = library.rescan(user, id);
  await expect(library.rescan(user, id)).rejects.toThrow("still running");
  await queued;
  await library.idle();
  expect(library.detail(user, id)).toMatchObject({
    status: "completed",
    name: "Kept",
    saved: true,
  });
  expect(library.detail(user, id).failure).toContain("earlier result");
  expect(String(await library.screenshot(id, "1-1440.jpg"))).toBe("v1");

  await library.rescan(user, id);
  await library.idle();
  expect(library.detail(user, id).failure).toBeNull();
  expect(library.detail(user, id).thumbnail).toMatch(/1-1440\.jpg\?v=\d+$/);
  expect(String(await library.screenshot(id, "1-1440.jpg"))).toBe("v3");
  expect((await open()).markdown(id)).toContain("# Design DNA");
  expect(pages).toEqual([6, 6, 6]);
  await expect(library.rescan("someone-else", id)).rejects.toThrow("not found");
});

it("persists private bookmarks without scheduling a scan", async () => {
  const owner = await signUp("links@example.test");
  const other = await signUp("private@example.test");
  const url = "https://EXAMPLE.test/pricing?q=1#plans";
  const save = () => call("/bookmarks", owner, { url });
  expect((await call("/bookmarks")).statusCode).toBe(401);
  expect(
    (await call("/bookmarks", owner, { url }, "https://foreign.test"))
      .statusCode,
  ).toBe(403);
  for (const invalid of [
    "javascript:alert(1)",
    "file:///tmp/file",
    "https://user:pass@example.test/",
  ])
    expect((await call("/bookmarks", owner, { url: invalid })).statusCode).toBe(
      400,
    );
  const [first, second] = await Promise.all([save(), save()]);
  expect(first.statusCode).toBe(200);
  const entry = first.json();
  expect(second.json()).toEqual(entry);
  expect(entry.url).toBe("https://example.test/pricing?q=1#plans");
  expect((await call("/bookmarks", owner)).json()).toEqual([entry]);
  expect((await call("/library", owner)).json()).toEqual([]);
  expect((await call("/bookmarks", other)).json()).toEqual([]);
  const path = "/bookmarks/" + entry.id + "/delete";
  expect((await call(path, other, {})).statusCode).toBe(404);
  const accounts = await LocalAccounts.open(root);
  const user = await accounts.require(owner);
  expect(await (await openLibrary()).bookmarks(user.id)).toEqual([entry]);
  expect((await call(path, owner, {})).statusCode).toBe(200);
  expect((await call("/bookmarks", owner)).json()).toEqual([]);
});
