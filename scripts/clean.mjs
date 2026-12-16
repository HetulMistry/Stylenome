import { readdir, rm } from "node:fs/promises";
await rm(".turbo", { recursive: true, force: true });
for (const group of ["apps", "packages"]) {
  for (const folder of await readdir(group, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    for (const path of [
      "dist",
      ".astro",
      ".next",
      ".turbo",
      "tsconfig.tsbuildinfo",
    ]) {
      await rm(`${group}/${folder.name}/${path}`, {
        recursive: true,
        force: true,
      });
    }
  }
}
