import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const registry = "https://npm.pkg.github.com";
const repository = "https://github.com/HetulMistry/Stylenome";
const prefix = "@hetulmistry/stylenome-";
// Dependencies precede their consumers in the release list.
const descriptions = {
  "design-schema":
    "Validate computed styles, snapshots and design systems with Zod.",
  intelligence:
    "Normalize CSS colors and rank observed colors and typography by frequency.",
  generator:
    "Turn a page snapshot into a validated design system with evidence references.",
  exporters: "Serialize design observations as JSON or CSS color variables.",
  dna: "Analyze captured pages and stylesheets, compare design fingerprints and derive tokens.",
  contracts: "Validate the requests and responses of the Stylenome API.",
  "api-client":
    "Call a self-hosted Stylenome API with typed requests and responses.",
  motion:
    "Compose and sample CSS animation timelines and inspect captured motion.",
};
const tsc = resolve("node_modules/typescript/bin/tsc");
const scratch = mkdtempSync(join(tmpdir(), "stylenome-"));
const versions = new Map();
const archives = {};
const examples = [];
const json = (path, data) =>
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");

function pack(id, description) {
  const source = join("packages", id);
  const manifest = JSON.parse(
    readFileSync(join(source, "package.json"), "utf8"),
  );
  const name = prefix + id;
  const dependencies = {};
  for (const [key, value] of Object.entries(manifest.dependencies)) {
    if (value === "workspace:*") {
      assert(versions.has(key), "Missing release dependency " + key);
      dependencies[key.replace("@stylenome/", prefix)] = versions.get(key);
    } else dependencies[key] = value;
  }

  const cwd = join(scratch, id);
  const dist = join(cwd, "dist");
  execFileSync(
    process.execPath,
    [
      tsc,
      "-p",
      source,
      "--outDir",
      dist,
      "--sourceMap",
      "false",
      "--declarationMap",
      "false",
    ],
    { stdio: "inherit" },
  );
  for (const file of readdirSync(dist, { recursive: true })) {
    if (!/\.(js|d\.ts)$/.test(file)) continue;
    const path = join(dist, file);
    const code = readFileSync(path, "utf8").replaceAll("@stylenome/", prefix);
    for (const [specifier] of code.matchAll(
      /@hetulmistry\/stylenome-[\w-]+/g,
    )) {
      assert(
        Object.hasOwn(dependencies, specifier),
        "Undeclared import " + specifier,
      );
    }
    writeFileSync(path, code);
  }
  if (id === "dna") {
    mkdirSync(join(cwd, "wasm"));
    copyFileSync(
      join(source, "wasm/median.wasm"),
      join(cwd, "wasm/median.wasm"),
    );
  }
  for (const file of ["LICENSE", "NOTICE"]) copyFileSync(file, join(cwd, file));
  const readme = readFileSync(join(source, "README.md"), "utf8").replaceAll(
    "\r\n",
    "\n",
  );
  writeFileSync(join(cwd, "README.md"), readme);
  const example = readme.match(/\x60{3}ts\n([\s\S]*?)\n\x60{3}/)?.[1];
  assert(example?.includes(name), "Missing usage example for " + name);
  examples.push(example);
  json(join(cwd, "package.json"), {
    name,
    version: manifest.version,
    description,
    license: "Apache-2.0",
    repository: {
      type: "git",
      url: "git+" + repository + ".git",
      directory: "packages/" + id,
    },
    homepage: repository + "/tree/main/packages/" + id,
    type: manifest.type,
    exports: manifest.exports,
    sideEffects: manifest.sideEffects,
    files: [...manifest.files, "NOTICE"],
    dependencies,
    publishConfig: { registry },
  });
  const [result] = JSON.parse(
    execSync("npm pack --offline --ignore-scripts --json", {
      cwd,
      encoding: "utf8",
    }),
  );
  const paths = result.files.map((file) => file.path);
  for (const required of [
    "LICENSE",
    "NOTICE",
    "README.md",
    "dist/index.js",
    "dist/index.d.ts",
    ...(id === "dna" ? ["wasm/median.wasm"] : []),
  ])
    assert(paths.includes(required), name + " missing " + required);
  versions.set(manifest.name, manifest.version);
  archives[name] = result.filename;
  copyFileSync(join(cwd, result.filename), join(scratch, result.filename));
  console.log(result.filename, result.integrity);
}

try {
  for (const [id, description] of Object.entries(descriptions))
    pack(id, description);
  // Install only the archives and the workspace's locked copy of Zod.
  const cwd = join(scratch, "consumer");
  mkdirSync(cwd);
  json(join(cwd, "package.json"), {
    private: true,
    type: "module",
    dependencies: {
      zod:
        "file:" +
        realpathSync("packages/design-schema/node_modules/zod").replaceAll(
          "\\",
          "/",
        ),
      ...Object.fromEntries(
        Object.entries(archives).map(([name, file]) => [
          name,
          "file:../" + file,
        ]),
      ),
    },
  });
  execSync(
    "npm install --install-links --offline --ignore-scripts --no-audit --no-fund",
    {
      cwd,
      stdio: "inherit",
    },
  );
  const samples = examples.map((code, i) => {
    const file = "example-" + i + ".mts";
    writeFileSync(join(cwd, file), code);
    return file;
  });
  execFileSync(
    process.execPath,
    [
      tsc,
      "--noEmit",
      "--strict",
      "--module",
      "NodeNext",
      "--target",
      "es2023",
      ...samples,
    ],
    { cwd, stdio: "inherit" },
  );
  for (const file of samples)
    execFileSync(process.execPath, [file], { cwd, stdio: "inherit" });
  const output = resolve("dist/github-packages");
  const files = Object.values(archives);
  mkdirSync(output, { recursive: true });
  for (const file of files)
    copyFileSync(join(scratch, file), join(output, file));
  writeFileSync(join(output, "release.txt"), files.join("\n") + "\n");
  console.log("Verified packages in", output);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
