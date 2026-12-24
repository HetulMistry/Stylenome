# No Redis for caching or rate limiting yet

Status: replaced by [ADR 0016](0016-databases.md), December 2026. The original decision was: keep rate limits in the API process and results on disk. Do not add Redis to the stack.

## What it would serve

- **Rate limiting.** The limits in `apps/api` count requests in memory. Both releases run one API process, so the counts are complete. A restart clears them. A second API process would keep its own counts and allow each client twice the limit.
- **Failed logins.** `LocalAccounts` also counts these in memory, so a shared rate limit alone would not cover several API processes.
- **Caching.** The library is held in memory and its files are on the local disk. Nothing expensive is recomputed on a read. Scans are meant to be fresh, so their results are not a cache.
- **Jobs.** pg-boss creates a job in the same PostgreSQL transaction as its scan. A queue in Redis would lose that.

More API processes are not possible today for another reason: sessions, accounts and the library are files with one writer. Redis would not change that.

## Measurements

`bun run benchmark:state` starts temporary Redis 7 and PostgreSQL 17 containers. One client, one request at a time, Docker Desktop on Windows 11:

| Operation             | Median    | 99th percentile |
| --------------------- | --------- | --------------- |
| Count in the process  | 0.0002 ms | 0.001 ms        |
| Count in Redis        | 0.61 ms   | 8.0 ms          |
| Count in PostgreSQL   | 0.64 ms   | 5.8 ms          |
| Read 228 KB from disk | 0.17 ms   | 0.5 ms          |
| Read it from Redis    | 1.86 ms   | 9.8 ms          |

Docker Desktop's port forwarding makes up much of the container times, so a Linux host will show lower ones. The comparison still holds for this deployment: a shared count costs a round trip on every request, Redis is no faster than the PostgreSQL that is already there, and a local file is quicker to read than a remote copy. The run does not measure many clients at once, where Redis should do better than PostgreSQL.

Redis would also add a service to run, secure, back up and update on a private single-operator server.

## When to decide again

Look at this again when the API has to run as more than one process. That needs, in this order:

1. Sessions, accounts and the library in PostgreSQL.
2. Shared counts for rate limits and failed logins. Start with an unlogged PostgreSQL table, which adds no service.
3. Redis or a compatible server, as an option that is off by default, if those counts become a measurable load on PostgreSQL. `@fastify/rate-limit` accepts such a store.

The limits count by client address. Behind the bundled Nginx gateway every request has the gateway's address, because the API does not trust forwarded addresses. That is fine for one operator. Configure the trusted proxy before relying on limits for each client.
