import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { ApiRequestError, createApiClient } from "@stylenome/api-client";
import { themeScript } from "../../apps/web/app/ui/theme-script.js";

afterEach(() => vi.unstubAllGlobals());

const answer = async (response: Response) => {
  vi.stubGlobal("fetch", () => Promise.resolve(response));
  const error = await createApiClient("http://127.0.0.1:4000")
    .library()
    .catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(ApiRequestError);
  const { status, response: body } = error as ApiRequestError;
  return [status, body.code, body.message];
};

it.each([
  ["an empty body", new Response(null, { status: 502 })],
  ["a web page", new Response("<html>502</html>", { status: 504 })],
  [
    "an API that is stopping",
    Response.json({ code: "Service Unavailable" }, { status: 503 }),
  ],
])("explains %s in place of an answer", async (_, response) => {
  expect(await answer(response)).toEqual([
    response.status,
    "UNAVAILABLE",
    "Stylenome is not answering. Try again in a moment.",
  ]);
});

it("keeps what the API says about its own errors", async () => {
  const body = { code: "AI_FAILED", message: "No key.", requestId: "1" };
  expect(await answer(Response.json(body, { status: 502 }))).toEqual([
    502,
    "AI_FAILED",
    "No key.",
  ]);
});

it("gives the error page the theme of the site", () => {
  const read = (file: string) =>
    readFileSync(`apps/web/app/${file}`, "utf8").replaceAll("\r\n", "\n");
  const page = read("50x.html");
  const [light, dark] = read("globals.css").split('data-theme="dark"');
  expect(page).toContain(`<script>${themeScript}</script>`);
  const tokens = [
    ...page.matchAll(/(--color-[a-z-]+): light-dark\((#\w+), (#\w+)\)/g),
  ];
  expect(tokens.length).toBeGreaterThan(5);
  for (const [, name, day, night] of tokens) {
    expect(light).toContain(`${name}: ${day};`);
    expect(dark).toContain(`${name}: ${night};`);
  }
});
