import { expect, it, vi } from "vitest";
import { resolvePublicDestination } from "@stylenome/security";

const lookup = vi.hoisted(() => vi.fn());
vi.mock("node:dns/promises", () => ({ lookup }));

it("retains a bounded set of checked addresses from both families", async () => {
  lookup.mockResolvedValueOnce(
    [
      "2606:4700:4700::1111",
      "2606:4700:4700::1111",
      "2606:4700:4700::1001",
      "2001:4860:4860::8888",
      "2001:4860:4860::8844",
      "1.1.1.1",
    ].map((address) => ({ address })),
  );
  expect(await resolvePublicDestination("https://site.test")).toEqual({
    address: "2606:4700:4700::1111",
    alternatives: ["1.1.1.1", "2606:4700:4700::1001", "2001:4860:4860::8888"],
    port: 443,
  });
  expect(lookup).toHaveBeenCalledTimes(1);
});

it("rejects a private address even beyond the fallback limit", async () => {
  lookup.mockResolvedValueOnce(
    ["1.1.1.1", "1.0.0.1", "8.8.8.8", "8.8.4.4", "127.0.0.1"].map(
      (address) => ({ address }),
    ),
  );
  await expect(
    resolvePublicDestination("https://site.test"),
  ).rejects.toMatchObject({ code: "PRIVATE_DESTINATION" });
});
