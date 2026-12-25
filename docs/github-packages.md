# Stylenome libraries

Six experimental libraries are public on [GitHub Packages](https://github.com/HetulMistry?tab=packages). The [first release](https://github.com/HetulMistry/Stylenome/actions/runs/51611397458) published version `0.1.0` of each library. Use the registry links below to check available versions. The examples track `main`.

The API client and its contracts are new. They are packaged and verified with the others and become available with the next release.

| GitHub Packages                                                                                                             | Example                                            | Use it to                                                           |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------- |
| [`@hetulmistry/stylenome-design-schema`](https://github.com/users/HetulMistry/packages/npm/package/stylenome-design-schema) | [Usage](../packages/design-schema/README.md#usage) | Validate observations, snapshots and reports.                       |
| [`@hetulmistry/stylenome-intelligence`](https://github.com/users/HetulMistry/packages/npm/package/stylenome-intelligence)   | [Usage](../packages/intelligence/README.md#usage)  | Normalize colors and rank observations with evidence IDs.           |
| [`@hetulmistry/stylenome-generator`](https://github.com/users/HetulMistry/packages/npm/package/stylenome-generator)         | [Usage](../packages/generator/README.md#usage)     | Convert a snapshot into a validated design report.                  |
| [`@hetulmistry/stylenome-exporters`](https://github.com/users/HetulMistry/packages/npm/package/stylenome-exporters)         | [Usage](../packages/exporters/README.md#usage)     | Write a report as JSON or extract CSS color variables.              |
| [`@hetulmistry/stylenome-dna`](https://github.com/users/HetulMistry/packages/npm/package/stylenome-dna)                     | [Usage](../packages/dna/README.md#usage)           | Inspect CSS, analyze page captures and compare design fingerprints. |
| [`@hetulmistry/stylenome-motion`](https://github.com/users/HetulMistry/packages/npm/package/stylenome-motion)               | [Usage](../packages/motion/README.md#usage)        | Compose timelines and sample CSS animation frames.                  |
| `@hetulmistry/stylenome-contracts` (next release)                                                                           | [Usage](../packages/contracts/README.md#usage)     | Validate API requests and responses.                                |
| `@hetulmistry/stylenome-api-client` (next release)                                                                          | [Usage](../packages/api-client/README.md#usage)    | Call a self-hosted Stylenome API with types.                        |

For a snapshot pipeline, parse the input with `snapshotSchema`, pass it to `generate`, then call `cssExport.export` or `jsonExport.export`. DNA uses richer page captures and has a separate data model. The examples use local data.

## Install a released package

Use Node.js 24.12 and ESM. Add the following line to the consuming project's `.npmrc` so other scopes keep their usual registry.

```ini
@hetulmistry:registry=https://npm.pkg.github.com
```

[GitHub's npm registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry) requires authentication even for public packages. Log in with your GitHub username and a personal access token (classic) with `read:packages` as the password. Keep credentials out of the repository.

```sh
npm login --scope=@hetulmistry --auth-type=legacy --registry=https://npm.pkg.github.com
npm install @hetulmistry/stylenome-motion
```

## Verify locally

Use the repository's Bun 1.4.5, Node.js 24.12 with npm, and Rust with rustup. From the repository root run

```sh
bun install --frozen-lockfile
rustup target add wasm32-unknown-unknown
bun run packages:check
```

The check builds the DNA kernel and workspace dependencies. It compiles fresh ESM and declaration files in temporary directories, rewrites internal imports and pins each workspace dependency to its release version. Source workspaces stay private under `@stylenome`. Only the eight packages listed in [the packaging script](../scripts/github-packages.mjs) are staged.

Each archive includes its README, license and notice. The check installs the archives together offline with the locked copy of Zod, type-checks the first TypeScript example from each README and executes it. No registry credentials are needed. On success, inspect `dist/github-packages/release.txt` for the current archives in dependency order. Older local archives may remain in that directory.

## Manual release

[GitHub Packages](../.github/workflows/github-packages.yml) runs only through manual dispatch. It is separate from the Changesets review and deployment workflows. The workflow must be present on the default branch before it can be dispatched.

1. For a preview, open **Actions → GitHub Packages → Run workflow** and leave the confirmation field blank. Download the `stylenome-packages` Actions artifact within seven days to inspect the archives. This job has read-only repository access.
2. Before a later release, bump each changed package's version in its workspace manifest. Bump dependents whenever their pinned versions change. Include documentation and bundled binary changes in this review. Run the preview again.
3. To release, select `main` in `HetulMistry/Stylenome` and enter exactly `PUBLISH`. The workflow repeats verification. Only the separate publish job receives `packages: write` and uses the repository's `GITHUB_TOKEN` with `https://npm.pkg.github.com`. It publishes the verified archives in order. No npmjs.com token is used.
4. Check the package versions and repository links on the [public profile](https://github.com/HetulMistry?tab=packages) while signed out. The workflow leaves [package visibility](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility) unchanged.

Publication is sequential. If it stops partway, inspect the failed step and rerun the failed publish job with the same artifacts. It skips versions with matching integrity and stops on conflicting contents. For a conflict, bump the affected versions and verify again. For permission errors, check Actions package write access and the linked repository's access to any existing packages.
