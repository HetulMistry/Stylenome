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
  if (
    !first ||
    addresses.some(
      ({ address }) => ipaddr.process(address).range() !== "unicast",
    )
  ) {
    throw new DomainError(
      "PRIVATE_DESTINATION",
      "Non-public destinations are blocked.",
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
