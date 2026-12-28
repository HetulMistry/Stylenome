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

const answers = (...addresses: string[]) =>
  lookup.mockResolvedValueOnce(addresses.map((address) => ({ address })));

it("reads the public IPv4 address inside a NAT64 address", async () => {
  answers("64:ff9b::5db8:d70e", "93.184.215.14");
  // The connection still needs the NAT64 address on an IPv6-only network.
  expect(await resolvePublicDestination("https://site.test")).toEqual({
    address: "64:ff9b::5db8:d70e",
    alternatives: ["93.184.215.14"],
    port: 443,
  });
});

it.each([
  ["loopback in NAT64", "64:ff9b::7f00:1"],
  ["private in NAT64", "64:ff9b::a00:1"],
  ["private in NAT64", "64:ff9b::c0a8:101"],
  ["cloud metadata in NAT64", "64:ff9b::a9fe:a9fe"],
  ["carrier network in NAT64", "64:ff9b::6440:1"],
  ["fake address of a VPN in NAT64", "64:ff9b::c612:5"],
  // Only the network itself knows where its own prefix leads.
  ["local NAT64 prefix", "64:ff9b:1::5db8:d70e"],
  ["fake address of a VPN", "198.18.0.5"],
  ["DNS filter", "0.0.0.0"],
  ["DNS filter", "::"],
])("blocks and explains a %s answer (%s)", async (_name, address) => {
  answers("93.184.215.14", address);
  await expect(
    resolvePublicDestination("https://site.test"),
  ).rejects.toMatchObject({
    code: "PRIVATE_DESTINATION",
    message: expect.stringContaining("VPN, ad blocker or DNS filter"),
  });
});

it("needs no DNS advice for an address typed by hand", async () => {
  for (const host of ["10.0.0.1", "[64:ff9b::a00:1]"])
    await expect(
      resolvePublicDestination(`http://${host}/`),
    ).rejects.toMatchObject({
      message: "Non-public destinations are blocked.",
    });
  expect(
    (await resolvePublicDestination("http://[64:ff9b::5db8:d70e]/")).address,
  ).toBe("64:ff9b::5db8:d70e");
});
