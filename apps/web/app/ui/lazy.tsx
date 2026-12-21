import { lazy, type ComponentType } from "react";

function Missing() {
  return (
    <p role="alert">This part of the page did not load. Reload to try again.</p>
  );
}

/**
 * Loads a component the first time it is rendered. A failed download shows a
 * message in its place and leaves the rest of the page working.
 */
export function lazyPart<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
) {
  return lazy<ComponentType<Props>>(async () => ({
    default: await load().catch(() => Missing),
  }));
}
