import { expect, it, vi } from "vitest";
import { loadPage, type Page } from "../../packages/core/src/visit.js";

const url = "https://site.test/";
const timeout = Object.assign(new Error("timeout"), { name: "TimeoutError" });
function fixture() {
  const goto = vi.fn().mockResolvedValue({ ok: () => true, status: () => 200 });
  const waitForLoadState = vi.fn().mockResolvedValue(undefined);
  const evaluate = vi.fn().mockResolvedValue(true);
  const page = { goto, waitForLoadState, evaluate } as unknown as Page;
  return {
    page,
    goto,
    waitForLoadState,
    evaluate,
    signal: new AbortController().signal,
  };
}
it("retries an interrupted opening only once", async () => {
  const { page, goto, signal } = fixture();
  goto.mockRejectedValueOnce(new Error("net::ERR_CONNECTION_RESET"));
  expect((await loadPage(page, url, signal)).status).toBe(200);
  expect(goto).toHaveBeenCalledTimes(2);
});
it("keeps readable content when deferred scripts stall", async () => {
  const { page, goto, waitForLoadState, signal } = fixture();
  waitForLoadState.mockRejectedValueOnce(timeout);
  expect((await loadPage(page, url, signal)).status).toBe(200);
  expect(goto).toHaveBeenCalledWith(
    url,
    expect.objectContaining({ waitUntil: "commit" }),
  );
  expect(goto).toHaveBeenCalledTimes(1);
});
it("does not accept an empty document after repeated timeouts", async () => {
  const { page, goto, waitForLoadState, evaluate, signal } = fixture();
  waitForLoadState.mockRejectedValue(timeout);
  evaluate.mockResolvedValue(false);
  await expect(loadPage(page, url, signal)).rejects.toThrow("too long");
  expect(goto).toHaveBeenCalledTimes(2);
});
it.each([
  "ERR_CERT_DATE_INVALID",
  "ERR_TOO_MANY_REDIRECTS",
  "ERR_TUNNEL_CONNECTION_FAILED",
])("does not retry %s or expose the requested URL", async (code) => {
  const { page, goto, signal } = fixture();
  goto.mockRejectedValue(new Error("net::" + code + " at " + url));
  await expect(loadPage(page, url, signal)).rejects.toMatchObject({
    code: "PAGE_UNAVAILABLE",
    message: expect.not.stringContaining(url),
  });
  expect(goto).toHaveBeenCalledTimes(1);
});
it("preserves cancellation during a failed connection", async () => {
  const { page, goto } = fixture();
  const controller = new AbortController();
  goto.mockImplementation(() => {
    controller.abort(new Error("cancelled"));
    throw timeout;
  });
  await expect(loadPage(page, url, controller.signal)).rejects.toThrow(
    "cancelled",
  );
  expect(goto).toHaveBeenCalledTimes(1);
});
