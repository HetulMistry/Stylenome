# Performance

Measured in December 2026 on one Windows 11 computer with 20 logical processors and Node.js 24. Use the numbers to compare versions on one computer, not as targets. Build first with `bun run build`. Close other Playwright browsers before the browser benchmark, because it counts all of them.

## DNA spacing

Run `bun run benchmark:wasm` to compare the Rust kernel and TypeScript on identical inputs. See [Rust spacing medians](wasm.md) for activation, prerequisites and how to read the CI results.

## Website scans

`bun run benchmark:crawl` scans a generated 12-page site that answers after 80 ms.

| Pages at once | Time   | Design file |
| ------------- | ------ | ----------- |
| 1             | 48.2 s | baseline    |
| 3             | 30.8 s | identical   |

The first four pages are read one after the other in both cases, because they change the viewport, the color scheme and the brand kit. The time saved therefore grows with the number of pages.

- Results are kept in the order the pages were taken, in `packages/core/src/lanes.ts`. Links, stylesheets and page limits then come out the same on every run. A scan that reaches its time or network budget can still stop at a different page.
- A page that crashes is replaced before the next address.
- A stylesheet already kept is not read from the browser again.
- Element captures share repeated strings. One hundred generated captures of 1,500 elements take 45 MB of heap instead of 87 MB.
- The text crawl keeps a digest of each page to detect repeats, not its whole text.

## Worker browser

`bun run benchmark:browser` runs 24 fixture jobs, four at a time.

| Browser     | Total  | Median job | Peak processes | Peak private memory |
| ----------- | ------ | ---------- | -------------- | ------------------- |
| One per job | 3.8 s  | 610 ms     | 15             | 286 MB              |
| Shared      | 0.97 s | 153 ms     | 7              | 182 MB              |

The shared browser starts with the first job, closes after a minute without work, and is replaced after 100 jobs or a crash. Each job has its own offline context. Public websites never share a browser. The CLI and local mode start one for each fixture scan.

## Web app

`bun run benchmark:web` loads each route in Chromium and adds up the scripts it downloads. Sizes are gzipped.

| Route                   | Before   | After    |
| ----------------------- | -------- | -------- |
| `/`                     | 127.8 KB | 99.2 KB  |
| `/login`                | 123.9 KB | 97.3 KB  |
| `/scan`                 | 125.5 KB | 98.5 KB  |
| `/dashboard`            | 168.2 KB | 104.2 KB |
| `/dashboard?tab=mashup` | 168.2 KB | 109.5 KB |
| `/dashboard/<id>`       | 162.3 KB | 105.5 KB |

React itself is about 65 KB of each. The rest came down as follows:

- The browser no longer gets the validation library. The shared packages are marked free of side effects, and plain limits live apart from the schemas.
- The landing page is static HTML with islands. The account link and page menu hydrate when the browser is idle, and the lower sections shortly before they scroll into view.
- Theme effects, react-select and the mashup editor load when first needed. A theme still switches when its effect cannot load.

The design page was measured without a stored design. One with several themes or scans also loads the dropdown, about 27 KB.

`tests/e2e/loading.spec.ts` holds a script budget for four routes. Raise one only on purpose.

## Production stack

`tests/deployment/load.mjs` loads the [private stack](deployment/pipeline.md) through its gateway. Readers ask for the landing page, the dashboard and three API routes without a pause. Then the worker empties a queue of 40 fixture scans while ten readers continue. Every request counts as another visitor, so request limits apply as they would to real ones.

| Readers | Requests each second | Median | 95%    | 99%    | Failed |
| ------- | -------------------- | ------ | ------ | ------ | ------ |
| 10      | 920                  | 5 ms   | 33 ms  | 43 ms  | 0      |
| 50      | 1,071                | 5 ms   | 171 ms | 214 ms | 0      |
| 100     | 1,076                | 5 ms   | 350 ms | 424 ms | 0      |

The 40 scans finished in 79 seconds with no failure. Ten readers then saw a median of 6 ms and 40 ms at 99%. The stack ran in Docker Desktop on the computer above, so a small server will be slower. The load generator shared its processors.

The first run failed at 100 readers. The gateway opened a connection for each request and ran out of local ports, so 7% of requests answered 502. It now keeps connections open.

Run it only against a disposable stack, because it registers the owner account:

```sh
docker compose -p stylenome-load -f compose.yml -f compose.vps.yml up -d --build --wait
docker compose -p stylenome-load -f compose.yml -f compose.vps.yml run --rm --no-deps -T api \
  node --input-type=module < tests/deployment/load.mjs
docker compose -p stylenome-load -f compose.yml -f compose.vps.yml down -v
```

`READERS`, `SECONDS` and `SCANS` change the load. Pass them with `-e`.

## Shared state

[ADR 0015](adr/0015-redis.md) has the Redis measurements and the decision.
