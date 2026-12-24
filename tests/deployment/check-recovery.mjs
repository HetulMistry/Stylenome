import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const { cookie, id } = JSON.parse(process.env.FIXTURE);
const api = "http://127.0.0.1:4000/api/v1";
const old = await fetch(api + "/projects", { headers: { cookie } });
assert.equal(old.status, process.env.RESTORED === "yes" ? 401 : 200);
if (process.env.RESTORED === "no") {
  const shot = await fetch(api + "/dna/" + id + "/shots/1-1440.jpg", {
    headers: { cookie },
  });
  assert.equal(await shot.text(), "fixture-shot");
}
assert.equal(
  await readFile(process.env.STORAGE_ROOT + "/fixture.txt", "utf8"),
  "fixture-auth",
);
assert.equal(
  await readFile(process.env.STYLENOME_ARTIFACT_ROOT + "/fixture.txt", "utf8"),
  "fixture-artifact\n",
);
