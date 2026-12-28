# PostgreSQL, MongoDB and Redis storage

Status: accepted, December 2026, by the project owner. Replaces the decision in [ADR 0015](0015-redis.md). Its measurements still hold.

| Store      | Holds                                                                                  | Used by                                      |
| ---------- | -------------------------------------------------------------------------------------- | -------------------------------------------- |
| PostgreSQL | Accounts, sessions, bookmarks, design records, and the server's projects, scans, jobs  | Server always, local mode with `MONGODB_URL` |
| MongoDB    | The files of saved designs in GridFS: `dna.json`, screenshots, text, motion and briefs | Server always, local mode with `MONGODB_URL` |
| Redis      | Request and failed-login counts, which expire within minutes                           | Both, with `REDIS_URL`                       |

Without `MONGODB_URL`, local mode keeps its files as described in [storage](0011-storage.md) and needs no database. Without `REDIS_URL`, counts stay in the API process.

## Turn it on in local mode

Uncomment `MONGODB_URL` and `REDIS_URL` in `.env`, then run:

```sh
bun run infra:up
bun run db:migrate
bun run dev:local
```

After that, `bun run dev:local` starts the containers itself when either URL uses their ports on this computer.

## Import

The first start copies existing accounts, bookmarks and designs from `STORAGE_ROOT`. The files stay unchanged and are not read again, so later changes exist only in the databases. Sessions are not copied: everyone logs in again. A damaged design is reported in the log and skipped. If a database fails during the import, nothing is recorded and the next start tries again.

`bun run stack:up` runs local mode in containers with the same databases and the same `./data`, so it shares accounts and designs with `bun run dev:local`. Run one of them at a time: `dev:local` removes the app containers when it starts, but stop `dev:local` yourself before `stack:up`. The server imports its `operator` account in the same way.

To go back to files, remove `MONGODB_URL`. Changes made in the databases are not written back.

## Limits

- **Migrate after an update.** Run `bun run db:migrate` again when a release adds a migration. Until then the API stops at start, because a column is missing. The server runs its migrations itself.
- **One API process.** Accounts, sessions and the library are held in memory. A PostgreSQL lock refuses a second process.
- **Redis is required once configured.** Requests fail while it is down, because continuing without limits would allow password guessing.
- **Quick scans in local mode** from `/scan` stay in memory, and their exports in `STORAGE_ROOT`.
- **MongoDB needs a CPU with AVX.** Some small or old virtual servers lack it, and the container then stops at start.
- **Back up PostgreSQL and MongoDB together.** Design records point to files in MongoDB. Redis needs no backup.
