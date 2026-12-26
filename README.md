# Veyra Public Support API · v1

[Developer docs](https://veyra-ai.wisp.uno/api/) · [Live FAQ demo](https://veyra-ai.wisp.uno/api/#live-demo) · [GitHub release](https://github.com/lowtidecoder/veyra-api/releases/tag/v1.0.0) · [npm](https://www.npmjs.com/package/@lowtidecoder/veyra-support/v/1.0.0)

Dependency-free public FAQ lookup for Veyra. It serves a versioned, hand-reviewed knowledge bundle and matches plain questions against that bundle. It does **not** call a model, connect to Discord, read support cases, accept attachments, retain questions, or require provider credentials. Repeated identical queries on one bundle yield the same result. No answer is invented when no entry matches.

## Use the public service

The public FAQ API is available at `https://veyra-public-support.lowtidecoder.workers.dev`. It requires no credentials and does not accept private support messages. For a bot that should use it, set `VEYRA_SUPPORT_ORIGIN` to that exact HTTPS origin. The API publishes [service health](https://veyra-public-support.lowtidecoder.workers.dev/health) and [public knowledge](https://veyra-public-support.lowtidecoder.workers.dev/v1/knowledge).

The [live browser demo](https://veyra-ai.wisp.uno/api/#live-demo) uses the hosted `GET /v1/demo/<topic>` route. It only accepts predefined FAQ topic IDs and shares the lookup quotas. Cross-origin browser access on this demo route is restricted to the exact official documentation origins (`https://veyra-ai.wisp.uno` and `https://veyra-ai-studio.github.io`); `/v1/lookup` remains available to server-to-server clients.

Try a live, preset FAQ with no setup:

```sh
curl https://veyra-public-support.lowtidecoder.workers.dev/v1/demo/music-lavalink
```

The demo returns an answer from the nine published FAQ topics, its source links, and a topic ID. The SDK works with ES modules and CommonJS on Node.js 22+. Installing it does not enable any existing Discord bot integration automatically.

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

See the [OpenAPI spec](openapi.yaml). Clients must send one short public product question and nothing else. Never pass ticket bodies, transcript excerpts, dialogue turns, usernames, IDs, credentials, contact details, upload links, or any other private content. The service rejects common private-input patterns but cannot automatically recognize all sensitive material. It does not log or echo the request body. Configure access logging, telemetry and proxies consistently with that privacy boundary. The hosted demo GET route grants browser access only to the two official docs origins. Use your own server for calls from other sites; POST lookup does not grant cross-origin browser access.

## Production and quotas

Serve a public deployment through a verified **HTTPS** reverse proxy with HSTS where appropriate. Leave Node bound to loopback for a same-machine proxy, or restrict the listener to a private network reachable only by the ingress. Do not expose the Node HTTP port directly to the internet. Use a managed certificate and a health probe for `/health`. Set the proxy request body limit to 2 KiB, add request/time/concurrency limits (including GET paths), and do not log or buffer bodies into access logs. Preserve public FAQ updates in Git; no data volume is required.

Node lookups are capped at 2 KiB and have a 3-second body read deadline; timed-out requests return HTTP 408 and close the connection. Compressed requests are rejected.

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

Install the [public npm package](https://www.npmjs.com/package/@lowtidecoder/veyra-support/v/1.0.0):

```sh
npm install @lowtidecoder/veyra-support@1.0.0
```

To build and test a local copy instead:

```sh
npm run test --prefix sdk
npm pack ./sdk
npm install ./lowtidecoder-veyra-support-1.0.1.tgz
```

The local source candidate is 1.0.1; the public npm package is still 1.0.0 until a separate publication. Verify the candidate archive with `bash scripts/check-support-sdk-pack.sh`. The SDK and API server are independently versioned; the API wire version stays `1`. See the [SDK rollout guide](sdk/README.md#rolling-out-updated-tickets-links) before changing the live FAQ knowledge. Existing consumers may still pin the immutable 1.0.0 GitHub archive until their lockfiles are updated.

## Chat API

The OpenAI-compatible chat API with Veyra's code modes moved to its own repository:
[`lowtidecoder/veyra-cloud`](https://github.com/lowtidecoder/veyra-cloud). It is not part
of the public support service.

## Cloudflare Workers (Free-compatible)

The Worker runs the same curated FAQ matcher and privacy checks as the Node server. There are no API keys, paid bindings, storage, model calls or outbound HTTP requests. This config uses the account’s `workers.dev` HTTPS address; no DNS change is required. Responses are not cached. The API must never receive private conversations, account identifiers, credentials or transcripts, even if an input screening rule would happen to catch them. The app never logs request bodies, URLs or IPs; this is not a promise about Cloudflare’s own infrastructure and security processing.

Use Node.js 22+ and [Wrangler](https://developers.cloudflare.com/workers/wrangler/install-and-update/) 4.36 or later. Example with a pinned CLI:

```sh
npx --yes wrangler@4.176.0 dev --local --ip 127.0.0.1 --port 8787
curl -fsS http://127.0.0.1:8787/health
curl -fsS -H 'Content-Type: application/json' \
  --data '{"question":"How do I open a Cerberus Tickets ticket?"}' \
  http://127.0.0.1:8787/v1/lookup
npx --yes wrangler@4.176.0 deploy --dry-run
```

To publish, use the account owner’s Cloudflare session (`wrangler login`) and run the pinned command with `deploy` without `--dry-run` on the **Workers Free** account. Confirm the HTTPS endpoints before setting a bot’s `VEYRA_SUPPORT_ORIGIN`. Do not put Cloudflare credentials in Discord or GitHub. If either rate-limit namespace ID in `wrangler.toml` is already in use on the account, choose two unused IDs to avoid sharing counters with another Worker.

- Lookups are bounded to 2 KiB with a 3-second body read deadline. Compressed requests are rejected. A disabled/unavailable limiter fails the lookup closed with `503`; exceeding a lookup quota yields `429`.
- [Cloudflare’s rate-limit bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) implement approximate per-location limits: 300 lookups/minute shared, then 20/minute per client ingress IP within each location. This is not a strict global limit. Shared NAT or proxy addresses may share a client quota. Workers Free is also subject to the account-wide [platform quotas](https://developers.cloudflare.com/workers/platform/limits/).
- `/health` and `/v1/knowledge` stay keyless, read-only, and subject to the platform account quota. Do not use this as a billable upstream or a queue.
