// The unmodified filtering proxy and address policy, in a container of its own.
import {
  openEgressProxy,
  resolvePublicDestination,
} from "../../packages/security/dist/index.js";

// Leaves a mark that proves this container has a route to the canary.
await fetch("http://10.77.0.10/egress-control");
await openEgressProxy({
  resolve: resolvePublicDestination,
  host: "0.0.0.0",
  port: 8888,
});
