/**
 * Keeps one copy of each string in a crawl. The browser sends every element's
 * font stack, colors and shadows anew, and most of them repeat on every page.
 */
export function internStrings() {
  const known = new Map<string, string>();
  const visit = (value: unknown): unknown => {
    if (typeof value === "string") {
      const same = known.get(value);
      if (same !== undefined) return same;
      // Long text rarely repeats, and the pool would keep it alive.
      if (value.length <= 300) known.set(value, value);
      return value;
    }
    if (value && typeof value === "object")
      for (const key of Object.keys(value)) {
        const record = value as Record<string, unknown>;
        const item = record[key];
        if (typeof item === "string" || (item && typeof item === "object"))
          record[key] = visit(item);
      }
    return value;
  };
  return <T>(value: T) => visit(value) as T;
}
