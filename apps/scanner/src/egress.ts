import { createLogger } from "@stylenome/logger";
import {
  createEgressGateway,
  resolvePublicDestination,
} from "@stylenome/security";

const logger = createLogger("egress", "info");
const server = createEgressGateway(resolvePublicDestination, "0.0.0.0");
server.listen(8888, "0.0.0.0", () => logger.info("Egress gateway ready"));
process.once("SIGTERM", () => {
  server.close();
  server.closeAllConnections();
});
