# Veyra Public Support API · v1

[Developer docs](https://veyra-ai.wisp.uno/api/) · [Veyra AI website](https://veyra-ai.wisp.uno/)

Dependency-free public FAQ lookup for Veyra. It serves a versioned, hand-reviewed knowledge bundle and matches plain questions against that bundle. It does **not** call a model, connect to Discord, read support cases, accept attachments, retain questions, or require provider credentials. Repeated identical queries on one bundle yield the same result. No answer is invented when no entry matches.

## Start locally

Use Node.js 22 or later:

```sh
npm ci
npm run check
npm test
npm start
```

The default listener is `http://127.0.0.1:8080`. Configuration comes only from the process environment. Use `node --env-file=.env server.mjs` to opt into a local file after copying `.env.example`. Do not put keys in this project; none are needed.

| Method | Path | Response |
| --- | --- | --- |
| GET | `/health` | Service and API version only |
| GET | `/v1/knowledge` | Published public FAQs and source links |
| POST | `/v1/lookup` | Matching FAQ and sources, or an explicit no-match |

```sh
curl -s http://127.0.0.1:8080/v1/lookup \
  -H 'Content-Type: application/json' \
  -d '{"question":"Can I self-host Veyra AI with Docker?"}'
```

See the [OpenAPI spec](openapi.yaml). Clients must send one short public product question and nothing else. Never pass ticket bodies, transcript excerpts, dialogue turns, usernames, IDs, credentials, contact details, upload links, or any other private content. The service rejects common private-input patterns but cannot automatically recognize all sensitive material. It does not log or echo the request body. Configure access logging, telemetry and proxies consistently with that privacy boundary. If you want to use it from a browser on another origin, proxy from your site server; the API does not publish a CORS grant.

## Production and quotas

Serve a public deployment through a verified **HTTPS** reverse proxy with HSTS where appropriate. Leave Node bound to loopback for a same-machine proxy, or restrict the listener to a private network reachable only by the ingress. Do not expose the Node HTTP port directly to the internet. Use a managed certificate and a health probe for `/health`. Set the proxy request body limit to 2 KiB, add request/time/concurrency limits (including GET paths), and do not log or buffer bodies into access logs. Preserve public FAQ updates in Git; no data volume is required.

Default POST limits are 20 lookups per minute per transport IP and 300 aggregate per process. `LOOKUP_PER_MINUTE` and `LOOKUP_GLOBAL_PER_MINUTE` tune the limits. Excess requests return HTTP 429 and `Retry-After`. The server normally ignores forwarding headers; behind a proxy this safely shares the proxy’s per-IP bucket. If isolated from direct access, set `TRUST_PROXY_REAL_IP=true` only when the proxy overwrites `X-Real-IP` from a validated address. Do not pass through visitor-supplied values. For multiple replicas, enforce production-wide quotas at the edge; in-memory limits do not coordinate across replicas.

If the service is publicly integrated, give the connector an explicit, fixed HTTPS target, post only a public product question, set a short network timeout, cap the response, and show answers as suggestions with their original source links. On rate limits, failures or no match, link to docs or offer human support. Do not have Cerberus Tickets forward private channel content.

## Content and future drafting

`knowledge.v1.json` contains only material suitable for publication. Before deployment, the site operator should review each entry and source, including cost and privacy wording, and confirm use of the brand. Changes to published facts should be reviewed against the linked primary docs; do not copy issues, transcripts, or proprietary material into the bundle.

A future staff-drafting version should be a separate authenticated integration, disabled by default. Authorize the staff member in Discord, require manual entry of a minimal public-safe prompt and an explicit preview/confirmation before sending, use scoped credentials and an HTTPS endpoint, and return the draft privately to the initiating member for review. It must never read or batch-export conversations; review provider processing, retention and costs before enabling.

## Shared npm client

The [Node SDK](sdk/) reads only preset public FAQ topics. It supports both
`import` and `require` on Node.js 22+. Cerberus Tickets, Cerberus Music and
Veyra Echo can use the same client without sending chat, playback activity or
Discord identifiers. Leave `VEYRA_SUPPORT_ORIGIN` blank to keep outbound support
lookup off.

Build and test a local npm package from this repository:

```sh
npm run test --prefix sdk
npm pack ./sdk
npm install ./lowtidecoder-veyra-support-1.0.0.tgz
```

The preview npm archive is pinned by exact GitHub commit and npm lockfile
integrity in each consuming bot. It is not a live API or an npm registry
release.
