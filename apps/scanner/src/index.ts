import { captureMotion, scanPage, scanSite, scrapeSite } from "@stylenome/core";
import { createLogger } from "@stylenome/logger";
import { createScanner } from "./server.js";

const logger = createLogger("scanner", "info");
// Without the gateway a scan would open its proxy here, inside the container
// that reads hostile pages.
if (!process.env.STYLENOME_EGRESS_URL)
  throw new Error("Set STYLENOME_EGRESS_URL to the egress gateway.");
const server = createScanner(
  { captureMotion, scanPage, scanSite, scrapeSite },
  (err) => logger.error({ err }, "Scan failed"),
);
server.listen(4100, "0.0.0.0", () => logger.info("Scanner ready"));
process.once("SIGTERM", () => {
  server.close();
  server.closeAllConnections();
});
