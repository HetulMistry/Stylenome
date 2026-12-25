// Claims a fresh stack, scans the bundled fixture and reads every artifact.
// Run it only against a disposable stack: the account it makes stays there.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const origin = process.argv[2] ?? "http://127.0.0.1:8080";
const headers = { origin, "content-type": "application/json" };
const call = (path, body) =>
  fetch(`${origin}/api/v1${path}`, {
    headers,
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
const registered = await call("/auth/register", {
  name: "Fixture",
  email: "fixture@example.test",
  password: `fixture-${randomUUID()}`,
});
assert.equal(registered.status, 201, "The stack already has an account");
headers.cookie = registered.headers.getSetCookie()[0].split(";")[0];

const project = await (
  await call("/projects", { name: "Fixture", url: "https://stylenome.test/" })
).json();
let scan = await (
  await call(`/projects/${project.id}/scans`, { mode: "single-page" })
).json();
const deadline = Date.now() + 60_000;
while (!["completed", "failed"].includes(scan.status)) {
  assert(Date.now() < deadline, `The scan is still ${scan.status}`);
  await sleep(500);
  scan = await (await call(`/scans/${scan.id}`)).json();
}
assert.equal(scan.status, "completed", scan.failure);
for (const format of ["json", "css", "png"]) {
  const file = await call(`/scans/${scan.id}/artifacts/${format}`);
  assert.equal(file.status, 200, format);
  assert((await file.arrayBuffer()).byteLength > 100, format);
}
console.log("The bundled fixture was scanned and its artifacts open.");
