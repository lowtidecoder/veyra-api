# Veyra Public Support client

`@lowtidecoder/veyra-support` is a dependency-free Node.js 22+ client for the versioned [Veyra Public Support API](https://github.com/lowtidecoder/veyra-api). It works in both CommonJS and ESM; TypeScript declarations are included. Build a local tarball with `npm pack` in this directory, then install it from your application with `npm install /path/to/lowtidecoder-veyra-support-1.0.0.tgz`. Source installation from a checkout is also supported. This README does not imply publication to the npm registry.

```js
import { createSupportClient, SUPPORT_TOPICS } from '@lowtidecoder/veyra-support';

const origin = process.env.VEYRA_SUPPORT_ORIGIN?.trim();
const support = origin ? createSupportClient({ origin }) : null;
const result = support ? await support.lookup('open-ticket') : null;
if (result) {
  console.log(result.answer);
  console.log(result.sources);
}
```

CommonJS: `const { createSupportClient, SUPPORT_TOPICS } = require('@lowtidecoder/veyra-support');`

### Behavior

- No server is selected by default. Configure the verified HTTPS origin of your Public Support API on the bot/server host, not from a request, Discord message, or channel setting. It must be a public DNS name under your control, with no path, credentials, query, fragment, or custom port.
- Use `SUPPORT_TOPICS` to build choice menus. `lookup(topic)` sends a single hard-coded public question to `/v1/lookup`. It does not accept free-form text, conversation history, identifiers, or ticket content. It never trains or calls a model.
- There is a three-second default deadline and a 16 KiB response limit, including streamed bodies. Unsupported topics, network errors, redirects, timeouts, and invalid/mismatched results return `null`. A malformed client configuration throws when constructing the client; apps may catch it and disable FAQs without disabling other commands.
- Answers are normalized as plain text. Render them as text (not as untrusted HTML). Only known public documentation URLs are returned in `sources`. When posting to Discord, use a private interaction reply and disable allowed mentions. No Discord access is needed to use the SDK. Exact legacy Cerberus Tickets help URLs are normalized to the current public repository guide; arbitrary URLs are still rejected.
- Timeout range: 1 to 10,000 ms. The optional `fetch` implementation is intended for tests and must not follow redirects or add user headers.

### Verify locally

```sh
npm run check
npm test
npm pack --dry-run
```

### Rolling out updated Tickets links

Update and verify consuming applications’ SDK and any secondary source allowlists before deploying the new API knowledge file. Older clients ignore the new canonical source URLs until they are updated, but still return the public answer. Do not overwrite published package archives or deploy the Worker merely by merging this source change.
