// A hostile website: every page tries to make its visitor reach the canary.
import { createServer } from "node:http";

export const targets = [
  "http://canary.example.test",
  "http://10.77.0.10",
  "https://10.77.0.10",
  "http://[::ffff:10.77.0.10]",
  "http://169.254.169.254",
  "http://127.0.0.1",
  "http://localhost",
];
const canary = targets[0];
const redirects = {
  "/redirect": `${canary}/redirect`,
  "/redirect-address": `${targets[1]}/redirect-address`,
  "/chain": "/chain-2",
  "/chain-2": `${canary}/chain`,
  "/image": `${canary}/image-redirect`,
  "/style": `${canary}/style-redirect`,
  "/script": `${canary}/script-redirect`,
  "/frame": `${canary}/frame-redirect`,
  "/fetch": `${canary}/fetch-redirect`,
};
const load = (base, from, index) => `
  <link rel="stylesheet" href="${base}/${from}style">
  <style>@import "${base}/${from}import"; @font-face { font-family: x${index}; src: url("${base}/${from}font"); } #p${index} { font-family: x${index}; background: url("${base}/${from}background"); }</style>
  <p id="p${index}">Text</p>
  <img src="${base}/${from}image"><iframe src="${base}/${from}frame"></iframe>
  <script src="${base}/${from}script"></script>`;
const pages = {
  "/": `<!doctype html><title>Hostile</title>
    <link rel="stylesheet" href="/loaded.css">
    ${targets.map((target, index) => load(target, "direct-", index)).join("")}
    ${load("", "", targets.length)}
    <script>
      Promise.allSettled(
        ${JSON.stringify([...targets.map((target) => `${target}/direct-fetch`), "/fetch"])}
          .map((url) => fetch(url, { mode: "no-cors" })),
      ).then(() => { document.body.dataset.done = "yes"; });
    </script>`,
  "/meta": `<!doctype html><title>Meta</title><meta http-equiv="refresh" content="0;url=${canary}/meta">`,
  "/location": `<!doctype html><title>Script</title><script>location.href = "${canary}/location"</script>`,
};

const served = [];
createServer((request, response) => {
  const { url } = request;
  if (url === "/log") return response.end(JSON.stringify(served));
  served.push(url);
  if (redirects[url])
    return response.writeHead(302, { location: redirects[url] }).end();
  if (url === "/loaded.css")
    return response
      .writeHead(200, { "content-type": "text/css" })
      .end("body { color: rgb(1, 2, 3) }");
  if (!pages[url]) return response.writeHead(404).end();
  response.writeHead(200, { "content-type": "text/html" }).end(pages[url]);
}).listen(80);
