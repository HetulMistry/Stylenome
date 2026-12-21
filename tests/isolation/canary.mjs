// A private service that records every request it gets.
import { createServer } from "node:http";

const hits = [];
createServer((request, response) => {
  if (request.url === "/log") return response.end(JSON.stringify(hits));
  hits.push(request.url);
  response.end("private");
}).listen(80);
