/** Decides whether something follows an input, such as scrolling, or only runs beside it. */

const spread = (values: number[][]) =>
  values.length < 2
    ? 0
    : Math.max(
        0,
        ...values[0]!.map(
          (_, i) =>
            Math.max(...values.map((value) => value[i] ?? 0)) -
            Math.min(...values.map((value) => value[i] ?? 0)),
        ),
      );

/**
 * The components that follow the input, by index. One matrix can turn by itself,
 * move with the pointer and rotate while dragged.
 */
export function followedParts(
  samples: { at: string; value: number[] }[],
  idle: number[][] = [],
) {
  const size = Math.max(
    0,
    ...samples.flatMap(({ value }) => value.map(Math.abs)),
  );
  const part = (value: number[], i: number) => [value[i] ?? 0];
  return (samples[0]?.value ?? []).flatMap((_, i) =>
    follows(
      samples.map(({ at, value }) => ({ at, value: part(value, i) })),
      idle.map((value) => part(value, i)),
      size,
    )
      ? [i]
      : [],
  );
}

/**
 * A value that follows an input varies with it, and returns when the input does.
 * Without a second visit, only a value that otherwise never moves counts.
 */
export function follows(
  samples: { at: string; value: number[] }[],
  idle: number[][] = [],
  size = Math.max(0, ...samples.flatMap(({ value }) => value.map(Math.abs))),
) {
  const range = spread(samples.map(({ value }) => value));
  const alone = spread(idle);
  if (range <= Math.max(1e-6, size * 1e-4, alone * 3)) return false;
  const first = new Map<string, number[]>();
  let visits = 0;
  for (const { at, value } of samples) {
    const before = first.get(at);
    if (!before) first.set(at, value);
    else if (spread([before, value]) > range * 0.3) return false;
    else visits++;
  }
  return visits > 0 || alone === 0;
}
