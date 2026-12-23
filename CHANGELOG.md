# Changelog

All notable changes to this project are documented in this file.

The format follows **Keep a Changelog** and this project adheres to **Semantic Versioning (SemVer)**.

---

## [2.2.2] — 2026-12-23

### Fixed

- Parsed XML tool calls in both streaming and non-streaming responses, and excluded unfinished ` thinking` blocks from XML stream output.
- Reported `max_tokens` as the stop reason when streaming finishes due to the upstream token limit.
- Rejected malformed `system`, `tools`, and non-integer `max_tokens` request fields with a controlled `400` error.
- Bounded automatic port scanning at port `65535` and forced remaining connections closed after the shutdown timeout.

---

## [2.2.1] — 2026-07-19

### Security

- Bound the proxy exclusively to `127.0.0.1`, removed wildcard CORS, and added generated bearer/API-key authentication for `/v1/messages`.
- Added automatic migration from the public `default` token, atomic private JSON writes, and startup permission repair for adapter-owned files on POSIX systems.
- Redacted complete upstream error response bodies from local error logs.

### Fixed

- Bounded generated and provider-supplied streaming tool IDs, removed request-ID whitespace, normalized invalid upstream statuses, and returned controlled `502` errors for malformed non-stream responses.
- Returned zero-valued usage when an otherwise valid upstream response omits usage data, without recording fabricated local usage.
- Integrated Fastify's manual streaming lifecycle only after the upstream stream is created and cleared graceful-shutdown timers after successful close.

### Documentation

- Documented loopback-only operation, proxy-token migration, manual `--no-claude-settings` setup, Windows storage behavior, and upstream error-log redaction.

---

## [2.2.0] — 2026-05-30

### Added

- **Azure OpenAI**: Added support for `max_completion_tokens` on Azure OpenAI endpoints.

### Fixed

- **Claude Code**: Accepted unknown message roles and missing or empty content blocks to ensure compatibility with Claude Code v2.1.156+.
- **Tests**: Added comprehensive test coverage for request conversion error branches, ensuring 100% patch coverage.

---

## [2.1.2] — 2026-05-30

### Fixed

- **Logger**: Fixed simple info logging to serialize metadata on a single line for compatibility with line-oriented log collectors while ensuring consistent cyan console coloring.
- **Logger**: Resolved non-actionable logger debug comments.
- **Streaming**: Enhanced streaming tests to strictly verify that `input_tokens` is omitted from the `message_delta` event's usage object.

### Performance

- **Metadata**: Implemented an in-memory cache for `loadMetadata` to eliminate redundant synchronous disk reads, reducing lookup times from ~160ms to ~1ms.
- **XML Mode**: Switched to array accumulation and join for XML-mode user content formatting to ensure efficient O(N) allocation.

### Refactored

- **UI Module**: Refactored the `UI` module to use the central logger instead of standard `console.log`.

---

## [2.1.1] — 2026-04-20

### Fixed

- **Streaming**: Fixed duplicate text block stops in native streaming mode when streamed text is followed by a native tool call. This prevents duplicate assistant preamble rendering in Claude Code.
- **Streaming**: Fixed tool block index handling to ensure tool blocks close with the same index they started with.

---

## [2.1.0] — 2026-01-19

### Added

- **CLI**: Added `--no-claude-settings` flag to skip automatic Claude Code settings modification

---

## [2.0.0] — 2025-12-30

### Breaking Changes

- **Node.js Requirement**: Raised minimum supported Node.js version to **v20.0.0**.

### Added

- **XML Tool Calling**: Added support for models lacking native tool usage via XML injection, output parsing, and history reconstruction.
- **Deterministic Output**: Enforced `temperature: 0` and `<think>` block filtering for XML mode to ensure reliability.
- **CLI Setup**: Added interactive configuration for tool styles (`native` vs `xml`) and model capabilities.

### Fixed

- **XML History**: Resolved conversation history mismatches during multi-turn tool interactions.
- **XML Parsing**: Improved resilience against whitespace variations and case sensitivity in model outputs.

---

## [1.2.1] — 2025-12-26

### Fixed

- **Streaming Usage**: Fixed zero-token reporting and handled usage data in empty end-of-stream chunks.
- **Update Logic**: Switched to Semantic Versioning for accurate update detection.

---

## [1.2.0] — 2025-12-22

### Added

- **Logging**: Added tracking for token usage (input/output/cache) and detailed error reporting.
- **Update System**: Added non-blocking update checks, smart upgrade prompts, and metadata storage.

### Improved

- **Performance**: Implemented zero-dependency update checks and race-safe JSON utilities to prevent CLI blocking.

---

## [1.1.5] — 2025-12-21

### Fixed

- **Azure OpenAI**: Adjusted prompt caching limits to comply with stricter provider constraints.

---

## [1.1.4] — 2025-12-20

### Fixed

- **ID Deduplication**: Reworked ID generation to preserve constraints while ensuring uniqueness.

---

## [1.1.3] — 2025-12-20

### Fixed

- **ID Handling**: Removed logic that caused ID mismatches across tool/result pairs.

---

## [1.1.2] — 2025-12-20

### Fixed

- **ID Format**: Initial fix for strict identifier formats (superseded by v1.1.3).

---

## [1.1.1] — 2025-12-20

### Fixed

- **API Compatibility**: Removed unsupported fields to prevent validation errors with strict providers.
- **Assistant Prefill**: Disabled prefill messages for providers that do not support them.

### Improved

- **Logging**: Simplified standard output while preserving details in debug mode.

---

## [1.1.0] — 2025-12-18

### Added

- **Core**: Added comprehensive request validation, ID tracing, and graceful server shutdown.
- **Logging**: implemented structured logging with timestamps and color support.
- **Docs**: Added complete API documentation.

### Improved

- **Internal**: Migrated to a high-performance web framework and significantly increased test coverage.

---

## [1.0.0] — 2025-12-17

### Added

- **Initial Release**: Launched **Claude Adapter** with CLI, proxy server, and persistent config.
- **Core Features**: Included Anthropic-to-OpenAI conversion, SSE streaming, and bidirectional tool support.
