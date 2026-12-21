import { connect } from "node:net";

const [host, port] = process.argv.slice(2);
connect(Number(port), host)
  .on("connect", () => process.exit(0))
  .on("error", () => process.exit(1));
