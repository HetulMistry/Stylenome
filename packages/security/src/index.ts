import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import { DomainError } from "@stylenome/errors";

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

export async function assertPublicDestination(
  input: string | URL,
): Promise<void> {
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
    : await lookup(host, { all: true });
  if (
    !addresses.length ||
    addresses.some(
      ({ address }) => ipaddr.process(address).range() !== "unicast",
    )
  ) {
    throw new DomainError(
      "PRIVATE_DESTINATION",
      "Non-public destinations are blocked.",
    );
  }
}
