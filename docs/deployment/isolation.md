# Scanner network isolation

Public pages are opened only by the `scanner` container. It joins internal networks, holds no secrets, and reaches the internet through one container, the `egress` gateway. This check verifies that boundary without contacting a public host.

```sh
bun run verify:isolation
```

It needs Docker with Compose v2.24 or later. The first run builds the image, which takes a few minutes. It uses the separate Compose project `stylenome-isolation`, publishes no ports, and removes its containers, networks and volumes when it ends. The image `stylenome-isolation-worker` stays for the next run.

## How a scan reaches the internet

1. The API or worker sends the address to the scanner over the internal `scan` network.
2. The scanner opens a session on the egress gateway. The session is one request that stays open, with its own proxy port and its own limits on bytes and connections.
3. The gateway resolves each destination, refuses private and reserved addresses and ports other than 80 and 443, and connects to the address it checked.
4. When the scan ends, stops or crashes, the request closes and the proxy closes with it.

At most three scans run at once. The API and worker validate the result, and the library accepts only the file names it knows.

## What runs in the check

`compose.isolation.yml` changes the definitions from `compose.yml`:

| Service   | Networks                     | Purpose                                                                            |
| --------- | ---------------------------- | ---------------------------------------------------------------------------------- |
| `scanner` | `scan`, `crawl`              | The deployed container, networks and seccomp profile                               |
| `egress`  | `crawl`, `public`, `private` | The deployed gateway and address policy                                            |
| `site`    | `public`                     | A hostile website. Its network is internal but uses a public range, `11.77.0.0/24` |
| `canary`  | `scan`, `private`            | Stands for a private service and records every request                             |

The scanner and the gateway can both reach the canary directly, and each leaves a mark there first. Only the browser configuration and the address policy keep a page away from it, so a canary that is down cannot pass for isolation.

## What is checked

- In every Compose file, the scanner and worker join only internal networks, and only the scanner shares a network with the gateway.
- The scanner has no default route and cannot connect to the public address, a private network it has not joined, or the cloud metadata address.
- A public page and its stylesheet load through the gateway.
- Navigations that redirect to the canary by name, by address and over two hops fail. So do a meta refresh and a script navigation.
- Stylesheets, imports, fonts, backgrounds, images, frames, scripts and `fetch` cannot reach the canary, the metadata address or loopback, directly or through a redirect.
- The site served every redirect. Chromium must report failed requests for the private redirect destinations, each direct canary resource type, and fetches to metadata and loopback. Any browser response from outside the fixture fails the check.

`tests/security/scanner.test.ts` checks the session limits, that a session closes with its scan, and that a malformed result is refused. The command exits with an error if any check fails. CI runs it before the private stack.

## Limits

The check covers IPv4, TCP and the browser. It does not test DNS queries by a compromised scanner process, and such a process could reach the API and worker on the `scan` network. The scanner and worker containers use [the seccomp profile from Playwright](../../infrastructure/docker/chromium-seccomp.json), which is Docker's default plus user namespaces. Stylenome also allows `chroot` in it, because these containers drop every capability and Docker then blocks that call. Chromium can use it only inside its own namespace.
