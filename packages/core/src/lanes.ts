/**
 * Runs up to one read per lane at a time and hands the results over in the order
 * the targets were taken. Whatever the results lead to, such as links to follow,
 * is then found in the same order on every run, however fast each page answers.
 */
export async function readInOrder<Lane, Target, Result>({
  lanes,
  next,
  read,
  commit,
}: {
  lanes: readonly Lane[];
  /**
   * The next target, or nothing for now. Asked again after each commit.
   * `pending` counts the targets taken but not committed.
   */
  next: (pending: number) => Target | undefined;
  read: (lane: Lane, target: Target) => Promise<Result>;
  commit: (target: Target, result: PromiseSettledResult<Result>) => void;
}): Promise<void> {
  const free = [...lanes];
  const taken: { target: Target; result?: PromiseSettledResult<Result> }[] = [];
  // One slow page must not let finished results pile up behind it.
  const most = lanes.length * 4;
  let wake = () => {};

  for (;;) {
    while (taken[0]?.result) {
      const { target, result } = taken.shift()!;
      commit(target, result!);
    }
    while (free.length && taken.length < most) {
      const target = next(taken.length);
      if (target === undefined) break;
      const lane = free.shift()!;
      const entry: (typeof taken)[number] = { target };
      taken.push(entry);
      void Promise.allSettled([read(lane, target)]).then(([result]) => {
        entry.result = result;
        free.push(lane);
        wake();
      });
    }
    if (!taken.length) return;
    await new Promise<void>((done) => {
      wake = done;
    });
  }
}
