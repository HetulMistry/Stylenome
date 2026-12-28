import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import { DomainError } from "@stylenome/errors";
import type { Destination } from "./egress.js";

export { openEgressProxy } from "./egress.js";
export { createEgressGateway, openGatewaySession } from "./gateway.js";
export type { Destination } from "./egress.js";

export function normalizeUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new DomainError("INVALID_URL", "Enter a valid HTTP or HTTPS URL.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new DomainError(
      "UNSAFE_URL",
      "Only HTTP and HTTPS URLs without credentials are allowed.",
    );
  }
  url.hash = "";
  return url;
}

const nat64 = ipaddr.IPv6.parseCIDR("64:ff9b::/96");

/**
 * IPv6-only networks reach an IPv4 site through a NAT64 address, whose last
 * four bytes are the real one (RFC 6052).
 */
function isPublic(text: string) {
  const address = ipaddr.process(text);
  const real =
    address instanceof ipaddr.IPv6 && address.match(nat64)
      ? new ipaddr.IPv4(address.toByteArray().slice(12))
      : address;
  return real.range() === "unicast";
}

/** Resolves a URL to checked public addresses on a standard web port. */
export async function resolvePublicDestination(
  input: string | URL,
): Promise<Destination> {
  const url = normalizeUrl(String(input));
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    (!host.includes(".") && !ipaddr.isValid(host))
  ) {
    throw new DomainError(
      "PRIVATE_DESTINATION",
      "Local destinations are blocked.",
    );
  }
  const addresses = ipaddr.isValid(host)
    ? [{ address: host }]
    : await lookup(host, { all: true }).catch(() => {
        throw new DomainError(
          "HOST_NOT_FOUND",
          "That website could not be found. Check the address.",
        );
      });
  const [first] = addresses;
  if (!first || !addresses.every(({ address }) => isPublic(address))) {
    throw new DomainError(
      "PRIVATE_DESTINATION",
      ipaddr.isValid(host)
        ? "Non-public destinations are blocked."
        : "DNS points this website to a non-public address, so it cannot be scanned. If the site is public, check for a VPN, ad blocker or DNS filter where Stylenome runs.",
    );
  }
  if (url.port) {
    throw new DomainError(
      "UNSAFE_PORT",
      "Only the standard HTTP and HTTPS ports are allowed.",
    );
  }
  // Keep a bounded selection from this same validated DNS answer.
  const alternate = addresses.find(
    ({ address }) =>
      ipaddr.parse(address).kind() !== ipaddr.parse(first.address).kind(),
  );
  const candidates = new Set([
    first.address,
    alternate?.address ?? first.address,
    ...addresses.map(({ address }) => address),
  ]);
  return {
    address: first.address,
    alternatives: [...candidates].slice(1, 4),
    port: url.protocol === "http:" ? 80 : 443,
  };
}

export async function assertPublicDestination(
  input: string | URL,
): Promise<void> {
  await resolvePublicDestination(input);
}
