// Run inside the isolated API container. Read credentials from stdin only.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const [email, password] = readFileSync(0, "utf8").split(/\r?\n/);
const origin = process.env.STYLENOME_WEB_ORIGIN;
let cookie = "";
async function request(path, method = "GET", body) {
  const response = await fetch("http://127.0.0.1:4000/api/v1" + path, {
    method,
    body,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      origin,
      cookie,
      ...(body ? { "content-type": "application/json" } : {}),
    },
  });
  if (!response.ok)
    throw new Error("Recovery check failed with HTTP " + response.status);
  return response;
}
const login = await request(
  "/auth/login",
  "POST",
  JSON.stringify({ email, password }),
);
cookie = login.headers.get("set-cookie").split(";")[0];
let summary;
try {
  const items = await (await request("/library")).json();
  const latest = items.find(
    (item) => item.kind === "scan" && item.status === "completed",
  );
  if (!latest) throw new Error("No completed scan to verify.");
  const path = "/library/" + encodeURIComponent(latest.id);
  const report = await (await request(path)).json();
  if (!report.markdown) throw new Error("Missing report.");
  const tokens = await (await request(path + "/tokens.json")).text();
  JSON.parse(tokens);
  const hash = createHash("sha256").update(report.markdown).update(tokens);
  if (report.thumbnail) {
    const shot = await (
      await request(report.thumbnail.slice("/api/v1".length))
    ).arrayBuffer();
    if (!shot.byteLength) throw new Error("Empty screenshot.");
    hash.update(new Uint8Array(shot));
  }
  summary = {
    id: latest.id,
    createdAt: latest.createdAt,
    saved: latest.saved,
    sha256: hash.digest("hex"),
  };
} finally {
  await request("/auth/logout", "POST");
}
console.log(JSON.stringify(summary));
