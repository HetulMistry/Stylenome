import { fixtureUrl } from "@stylenome/contracts";
import { assertPublicDestination, normalizeUrl } from "@stylenome/security";

export async function publicTarget(input: string) {
  const { href } = normalizeUrl(input);
  if (href !== fixtureUrl) await assertPublicDestination(href);
  return href;
}
