# Worker network isolation

The worker scans only the bundled fixture. In the released Compose files it joins one internal network, so its container has no route to the internet. This check verifies that boundary, and the controls that public scans would add to it, without contacting a public host.

```sh
bun run verify:isolation
```

It needs Docker with Compose v2. The first run builds the worker image, which takes a few minutes. It uses the separate Compose project `stylenome-isolation`, publishes no ports, and removes its containers, networks and volumes when it ends. The image `stylenome-isolation-worker` stays for the next run.

## What runs

`compose.isolation.yml` adds these parts to the worker definition from `compose.yml`:

| Service  | Networks                     | Purpose                                                                            |
| -------- | ---------------------------- | ---------------------------------------------------------------------------------- |
| `worker` | `backend`, `crawl`           | The deployed container, with a browser that knows only the proxy                   |
| `egress` | `crawl`, `public`, `private` | The filtering proxy and address policy of local mode, unchanged                    |
| `site`   | `public`                     | A hostile website. Its network is internal but uses a public range, `11.77.0.0/24` |
| `canary` | `backend`, `private`         | Stands for a private service and records every request                             |

The worker and the proxy can both reach the canary directly, and each leaves a mark there first. Only the browser configuration and the address policy keep a page away from it, so a canary that is down cannot pass for isolation.

## What is checked

- The worker in `compose.yml`, with and without `compose.vps.yml`, joins only internal networks.
- The worker container has no default route and cannot connect to the public address, a private network it has not joined, or the cloud metadata address.
- A public page and its stylesheet load through the proxy.
- Navigations that redirect to the canary by name, by address and over two hops fail. So do a meta refresh and a script navigation.
- Stylesheets, imports, fonts, backgrounds, images, frames, scripts and `fetch` cannot reach the canary, the metadata address or loopback, directly or through a redirect.
- The site served every redirect. Chromium must report failed requests for the private redirect destinations, each direct canary resource type, and fetches to metadata and loopback. Any browser response from outside the fixture fails the check.

The command exits with an error if any check fails. CI runs it before the private stack.

## Limits

Passing this check does not enable public scans. The API and the worker still refuse every URL but the fixture. Before that changes, the proxy needs to be deployed as a service with a connection and byte budget for each scan, and downloaded content needs isolated processing.

The verification stack turns off the default seccomp profile of the worker so that Chromium can create its own sandbox, which stays on. A deployment should use a profile that allows user namespaces instead, as described in [local Compose deployment](local-compose.md). The check covers IPv4, TCP and the browser. It does not test DNS queries by a compromised worker process.
