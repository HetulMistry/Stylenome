# Committing

This guide documents how commits are structured, worded, verified, and finalized in Stylenome. Both Codex (via `AGENTS.md`) and Claude Code (via `CLAUDE.md`, which imports `@AGENTS.md`) follow these rules.

## Workflow

1. **Check Git state before planning.** Run `git branch -vv`, `git status --short`, `git diff --stat`, and inspect the full diff plus any untracked files (`git ls-files --others --exclude-standard`).
2. **Audit untracked files.** Check whether an untracked file or directory was ever tracked before staging it.
   - Commit intentional source code, tests, docs, skills, and assets.
   - If a directory holds local generated logs, visit artifacts, or scratch output that were never committed (such as `.unslop-anything/`), add it to `.gitignore` instead of committing it.
   - Never commit secrets or local runtime state (`.env`, `STORAGE_ROOT/sessions.json`, keys, tokens, `data/`, `test-results/`, `playwright-report/`, `*.tsbuildinfo`, `packages/dna/wasm/median.wasm`).
   - If unsure whether an untracked file is source or local debris, inspect its contents or ask the user.
3. **Check for duplicates after pulling or switching branches.** If local edits overlap with upstream commits, compare the exact diffs first. Discard a local edit only when it is confirmed byte-identical to what is already in history; preserve any unique local work.
4. **Group and order commits.** Split unrelated changes into atomic commits and order them bottom-up along the dependency graph (see [Structuring and ordering commits](#structuring-and-ordering-commits)).
5. **Verify before committing.** Run the checks covering the changed files (see [Verification before committing](#verification-before-committing)) and fix failures before creating commits.
6. **Stage explicit paths and commit.** Use `git add -- <paths>` rather than blind `git add -A` or `git add .`. Let the Git hooks run without bypassing them.
7. **Verify a clean final state.** Re-check `git status --short` and `git log -n <N> --oneline --decorate`. Do not stop with unintended files left uncommitted (see [Windows and PowerShell notes](#windows-and-powershell-notes)).
8. **Report concisely.** List each commit hash, subject, and key files; summarize exact verification outcomes (including skipped tests); and state whether the branch is unpushed.

## Commit message format

`.husky/commit-msg` runs `bun run commitlint --edit "$1"` with `@commitlint/config-conventional` (`commitlint.config.mjs`).

```text
<type>(<scope>): <imperative summary>

<optional body explaining why or non-obvious trade-offs>

Refs: STYL-7, STYL-9
```

Omit `(<scope>)` when a change spans multiple areas or is repository-wide (for example, `docs: ...`, `ci: ...`, `chore: ...`).

### Types

| Type       | Use for                                                                           |
| ---------- | --------------------------------------------------------------------------------- |
| `feat`     | New product, package, API, CLI, worker, or UI capability                          |
| `fix`      | Bug, security, compatibility, or dependency override fix                          |
| `docs`     | README, ADRs, guides, agent instructions, roadmap, notices, and doc illustrations |
| `test`     | Unit, security, integration, or E2E test additions, updates, or stabilization     |
| `perf`     | Performance or bundle-size optimization                                           |
| `refactor` | Structural cleanup with no behavior change                                        |
| `build`    | Dependency updates, lockfile changes, Docker, or Astro build tooling              |
| `ci`       | GitHub Actions workflows and isolation verification scripts                       |
| `chore`    | Repo config, `.gitignore`, benchmarks, GitHub forms, and local dev setup          |
| `revert`   | Reverting an earlier commit                                                       |

### Scopes

Use the workspace directory name when the commit targets one app or package:

- Apps: `web`, `api`, `worker`, `cli`
- Packages: `api-client`, `browser`, `contracts`, `core`, `crawler`, `database`, `design-schema`, `dna`, `intelligence`, `logger`, `mcp`, `motion`, `queue`, `security`, `storage`

Use established cross-cutting scopes for non-package commits:

- Tests: `suite` (mixed unit/security/integration/E2E tests), `e2e`, `unit`, `test`
- Tooling and dependencies: `deps`, `deps-dev`, `dev`, `bench`, `docker`, `git`, `github`, `claude`
- Docs, ops, and releases: `readme`, `skills`, `ops`, `deployment`, `isolation`, `pipeline`, `releases`, `packages`, `auth`

Omit the scope rather than inventing a vague one.

### Subject lines

- Write in the imperative mood: `add`, `fix`, `refine`, `cover`, `document`, `remove`, `override`, `prepare`.
- Start lowercase, keeping proper nouns and acronyms capitalized (`README`, `WASM`, `AI`, `SEO`, `Astro`, `OpenRouter`, `OmniRoute`, `MCP`, `React`, `Guides`, `SharedBrowser`).
- Do not end with a period.
- Aim for **72 characters or fewer** so summaries stay readable in `git log` (commitlint rejects headers over 100 characters).
- Describe what actually changed across the staged files; avoid generic subjects like `update files` or `misc fixes`.
- If a subject needs multiple unrelated clauses joined by "and", split the commit.

### Bodies and trailers

- Keep simple commits subject-only. Add a short body only when the reason, compatibility behavior, or trade-off is not obvious from the diff.
- **Jira references** go in a `Refs:` footer trailer, not in the subject line. Separate multiple keys with commas:
  - Single ticket: `Refs: STYL-7`
  - Multiple tickets: `Refs: STYL-7, STYL-9`
  - Only include ticket keys provided or confirmed by the user; never invent them.
- Use separate `-m` flags when passing a footer via CLI:

  ```sh
  git commit -m "feat(dna): compare saved scans and measure perceptual token drift" -m "Refs: STYL-7"
  ```

- Keep commit signing enabled (`commit.gpgsign`). Never pass `--no-gpg-sign` or `--no-verify` unless the user explicitly asks.
- Do not add `Co-Authored-By` or other boilerplate trailers unless requested.

## Structuring and ordering commits

### Atomic commits and splitting policy

An **atomic commit** holds one cohesive logical change — one bug fix, feature slice, refactor, dependency change, config update, test suite update, or doc update — that makes sense on its own and can be reviewed or reverted without dragging unrelated edits along.

- **Never assume a dirty working tree is one commit.** Even when asked simply to commit "new changes", inspect the full diff and create **multiple commits** whenever distinct changes are present.
- **Split feature-wise / concern-wise first:** separate unrelated work (for example, a dependency override, a sidebar bug fix, a new DNA analyzer module, a dashboard UI feature, a skill bundle, and a README rewrite) into their own commits.
- **Split layer-wise inside a large feature or multi-ticket batch:** when one feature or Jira group spans multiple packages and apps, split it by architectural layer instead of making one oversized `feat:` commit across the whole stack.
- **Use a single commit only when everything belongs to one cohesive change** (for example, one small fix and its direct test, or a doc change and the image it embeds).
- **Split hunks when unrelated edits share a file:** if two unrelated changes live in the same file, stage only the relevant hunks (for example, `git add -p -- <path>`) so each commit stays focused.

### Bottom-up commit order

Order multi-commit batches **bottom-up** along the dependency graph so every commit builds logically on the previous ones:

1. **Tooling, dependencies, and config** — `fix(deps)`, `build(deps)`, `chore(github)`, `chore(claude)`, `chore` (`.gitignore`), `ci`
2. **Foundational packages** — `contracts`, `design-schema`, `intelligence`, `logger`, `storage`, `queue`, `security`, `browser`, `crawler`, `motion`
3. **Domain and pipeline packages** — `dna`, `core`, `ai`, `mcp`
4. **Service and client boundaries** — `api-client`, `api`, `worker`, `cli`
5. **Frontend** — `web`
6. **Cross-cutting tests and benchmarks** — `test(suite)`, `test(e2e)`, `test(unit)`, `ci(isolation)`, `chore(bench)`
7. **Docs, skills, notices, and assets** — `docs(skills)`, `docs`, `docs(readme)`, `docs(releases)`, `docs(packages)`

### Grouping guidelines

- **Small single-feature or bugfix batch:** keep the implementation and its matching test together in one commit (for example, `fix(web): blur sidebar controls after pointer use and cover Guides link`).
- **Multi-package or multi-ticket batch:** group cross-cutting test updates into one `test(suite): ...` commit (or `test(e2e):` / `test(unit):` when restricted to a single suite) after the implementation commits.
- **Linked docs and assets:** keep files that reference each other together so no commit introduces broken links (for example, `README.md` with new SVGs in `docs/assets/`, or `apps/web/.agents/skills/stylenome/` with `AGENTS.md`, `docs/adr/0014-frontend.md`, and `THIRD_PARTY_NOTICES.md`).
- **Repository map and architecture docs:** place them in the same commit as the new module or in a later `docs` commit, never before the module exists.

### Multi-commit patterns from repository history

**Mixed "new changes" batch** (split by concern, then ordered bottom-up):

```text
fix(deps): override domutils to 4.1.2
fix(web): blur sidebar controls after pointer use and cover Guides link
feat(dna): infer evidence-backed design decisions
feat(web): add home palette preview and client-side tab navigation
docs(skills): add Stylenome development guides and update frontend policy
docs: streamline README, add section illustrations, and update roadmap
```

**Multi-ticket Jira batch** (split by layer, ordered bottom-up, with `Refs:` trailers):

```text
feat(logger): redact share tokens from logged request URLs                  # Refs: STYL-9
feat(security): allow egress proxy to bind as a separate gateway           # Refs: STYL-8
feat(browser): support external egress gateway in public site sessions     # Refs: STYL-8
feat(contracts): add share token and scan comparison schemas               # Refs: STYL-7, STYL-9
feat(dna): compare saved scans and measure perceptual token drift          # Refs: STYL-7
feat(api-client): add share link, comparison, and owner path helpers       # Refs: STYL-7, STYL-9
feat(api): enforce owner access, revocable shares, and scan comparisons    # Refs: STYL-7, STYL-9
feat(web): add revocable share controls and token drift comparison UI      # Refs: STYL-7, STYL-9
ci(isolation): add worker network isolation stack and verification script  # Refs: STYL-8
test(suite): cover token drift, revocable sharing, and redirect isolation  # Refs: STYL-7, STYL-8, STYL-9
docs: document scan comparison, revocable shares, and worker isolation     # Refs: STYL-7, STYL-8, STYL-9
```

(The `# Refs: ...` notes above illustrate the footer trailer; put `Refs:` on its own line after a blank line in the real commit message.)

## Amending vs creating a new commit

- **Amend** only when the new change belongs to the **unpushed `HEAD` commit** (such as a missed line, typo, or follow-up tweak inside that exact logical change). Update the commit message if the summary or scope changed.
- **Never amend a commit that is already pushed** unless the user explicitly asks to rewrite history and force-push.
- **Create a new commit** whenever the change is a distinct fix, test, dependency update, doc update, or when `HEAD` is already pushed.

## Verification before committing

Run the checks covering your change and fix all errors before committing:

| Change scope                                     | Commands                                                                                                                |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Any code or test change                          | `bun run lint`, `bun run typecheck`, `bun run test`                                                                     |
| Packages, build config, API, worker, CLI, or web | `bun run build`                                                                                                         |
| Crawler, DNA extraction, or integration tests    | Relevant Vitest file (e.g. `bunx vitest run tests/integration/site-scan.test.ts`) or `bun run test:integration` with DB |
| UI, routes, CSS, or E2E tests                    | `bun run test:e2e` (after `bun run build`)                                                                              |
| Database schema or migrations                    | `bun run db:migrate` and `bun run test:integration` against a disposable PostgreSQL database (`DATABASE_URL`)           |
| Docs, Markdown, JSON, YAML, or CSS formatting    | Handled on staged files by `lint-staged`; use `bunx prettier --check --end-of-line auto <paths>` if checking manually   |

Report skipped checks honestly (for example, `routes.spec.ts` skips the `public build` metadata test when `PUBLIC_STYLENOME_SITE_URL` is unset). Do not claim an unrun or skipped check passed.

## Automatic Git hooks and formatting

- **`.husky/pre-commit`** runs `bun run lint-staged`:
  - `*.{js,mjs,ts,tsx}` — `eslint --fix`, then `prettier --write`
  - `*.{json,yml,yaml,md,css}` — `prettier --write`
- **`.husky/commit-msg`** runs `bun run commitlint --edit "$1"`.
- `.prettierignore` excludes `bun.lock`, `LICENSE`, `NOTICE`, build/output directories, and `/apps/web/.agents/skills/`.
- `.editorconfig` enforces UTF-8, LF, trailing newlines, and 2-space indentation.
- `.gitattributes` enforces LF on `*.sh`, `/.husky/*`, `*.Dockerfile`, `*.rs`, and `*.conf`, and marks `/apps/web/.agents/skills/**` as `-text`.

## Branches, pulling, pushing, and release tags

- Commit on the current branch unless the user explicitly asks to commit on another branch (such as `main`).
- If asked to pull and commit directly to `main`: isolate or stash local changes first (after removing only verified duplicates), switch to `main`, run `git pull --ff-only`, reapply local changes, resolve conflicts carefully, re-verify any affected code, and then commit.
- **Never push**, force-push, open or merge pull requests, or push tags unless the user explicitly asks. After committing, note how many commits ahead of the remote tracking branch `HEAD` is.
- Release tags (`v<version>` for the app, `stylenome-<name>@<version>` for published packages) are separate from regular commits; follow [Release tags](../CONTRIBUTING.md#release-tags).

## Windows and PowerShell notes

- **Stale CRLF `M` entries:** With `core.autocrlf=true`, `lint-staged` (`prettier --write`) and timestamp updates can leave files listed as `M` in `git status --short` with no content diff. Run `git diff --raw` first:
  - If `git diff --raw` is **empty**, refresh the index with `git add -u` and re-check `git status --short`.
  - If `git diff --raw` is **non-empty**, inspect the diff instead of running `git add -u`.
- **Full `format:check` on Windows:** `bun run format:check` can fail on untouched CRLF files; check only modified files with `bunx prettier --check --end-of-line auto <paths>` when validating locally.
- **Bracketed route paths (`[id]`):**
  - Prefix literal Git pathspecs with `:(literal)`, for example `:(literal)apps/web/app/dashboard/[id]/detail.tsx`.
  - Pass the parent directory (for example `apps/web/app/dashboard`) to Prettier CLI commands, since `[id]` is parsed as a glob.
  - Skip `.astro` and `.env.example` in ad-hoc Prettier checks (no configured parser).
- **PowerShell chaining:** Use `;` before variable assignments (never `&& $raw = ...`, which causes a `ParserError`).

## Final checklist

- [ ] Every modified and untracked file was intentionally committed, added to `.gitignore`, or explicitly reported as excluded.
- [ ] Commits are atomic, ordered bottom-up, and free of unrelated changes or secrets.
- [ ] Commit messages match Conventional Commits, use repo scopes, stay concise, and keep Jira keys in `Refs:` trailers.
- [ ] Hooks ran cleanly without `--no-verify` or `--no-gpg-sign`.
- [ ] Required verification checks passed and skipped checks are noted accurately.
- [ ] `git status --short` is clean (or exceptions are explained) and the branch was not pushed unless requested.
