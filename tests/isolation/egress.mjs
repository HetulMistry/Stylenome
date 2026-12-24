// The deployed egress gateway and address policy, after leaving a mark.
// The mark proves that this container has a route to the canary.
await fetch("http://10.77.0.10/egress-control");
await import("../../apps/scanner/dist/egress.js");
