# Veyra API v1.1.0

- Adds a **separate, self-hosted chat API** in `chat-api/`, with an OpenAI-compatible chat endpoint, streamed responses, coding modes, a Node client and a Discord example.
- The chat server listens on loopback by default. A non-loopback bind requires Veyra bearer keys. A separately configured upstream provider key is required for model responses.
- Includes [Veyra Support SDK v1.0.0 on GitHub Packages](https://github.com/lowtidecoder/veyra-api/pkgs/npm/veyra-support) as an alternative to npmjs.org. The SDK and FAQ protocol were not changed.

Download the chat API tarball and its checksum below, or use the GitHub source archive. See the [chat setup guide](https://github.com/lowtidecoder/veyra-api/blob/v1.1.0/chat-api/README.md). The chat API was **not deployed**; the existing Cloudflare FAQ service and public npm SDK remain as they were.
