<div align="center">

# Claude Adapter

![Claude Adapter Logo](assets/banner.png)

**Adapt any model for Claude Code**

[![npm version](https://img.shields.io/npm/v/claude-adapter.svg)](https://www.npmjs.com/package/claude-adapter)
[![codecov](https://codecov.io/gh/shantoislamdev/claude-adapter/graph/badge.svg)](https://codecov.io/gh/shantoislamdev/claude-adapter)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/node/v/claude-adapter.svg)](https://nodejs.org)

[Getting Started](#getting-started) â€¢
[Installation](#installation) â€¢
[Configuration](#configuration) â€¢
[API Reference](#api-reference) â€¢
[Contributing](#contributing)

</div>

---

## Overview

Unlock the full potential of Claude Code using **Claude Adapter**. It seamlessly connects Anthropic's powerful CLI to DeepSeek, GPT-Codex, Grok, and any OpenAI-compatible provider.

This adapter effectively "tricks" Claude Code into communicating with models it was not natively designed to support, handling all necessary protocol translations, header modifications, and payload restructuring in real-time.

### Key Features

- ðŸ”„ **Protocol Translation Layer** â€” Implements a robust bi-directional conversion engine that maps Anthropic's message format to OpenAI's chat completion schema on the fly.
- ðŸŒŠ **Server-Sent Events (SSE) Streaming** â€” Provides full support for real-time response streaming, preserving the interactive feel of Claude Code even when backed by different models.
- ðŸ› ï¸ **Tool Invocation Compatibility** â€” seamlessly translates tool definitions and function call requests, allowing complex agentic workflows to function correctly across model boundaries.
- âš¡ **Zero-Configuration Initialization** â€” Features an interactive CLI setup wizard that automates the generation of configuration files and environment variables.
- ðŸ”Œ **Authenticated Local Proxying** â€” Listens only on `127.0.0.1` and requires a generated proxy token, without modifying the Claude Code binary.

---

## Architecture

The adapter operates as a local HTTP server that mimics the Anthropic API structure while forwarding requests to an upstream OpenAI-compatible target.

```
â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”      â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”      â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚              â”€â”€â”€â”€â–¶                   â”€â”€â”€â”€â–¶                   â”‚
â”‚ Claude Code â”‚      â”‚  Claude Adapter â”‚      â”‚ OpenAI Endpoint â”‚
â”‚               â—€â”€â”€â”€â”€                   â—€â”€â”€â”€â”€                  â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜      â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜      â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
   Anthropic              Converts                  OpenAI
    Format                Formats                   Format
```

When Claude Code initiates a request, **Claude Adapter** intercepts it, transforms the payload (including system prompts, message history, and tool definitions) into a format compliant with the OpenAI specification, and dispatches it to the configured backend (e.g., OpenAI, Grok, or a local inference server). The response is then captured, re-serialized into the Anthropic message format, and returned to the client.

---

## Getting Started

### Prerequisites

- **Runtime Environment**: Node.js Version 20.0.0 or higher is required to execute the adapter.
- **API Access**: A valid API key for an OpenAI-compatible service (e.g., OpenAI, DeepSeek, XAI).

### Installation

To install the adapter globally on your system, execute the following command:

```bash
npm install -g claude-adapter
```

### Quick Start

1. **Initialize the Service:**
   Launch the adapter's interactive setup utility:

   ```bash
   claude-adapter
   ```

2. **Configuration Wizard:**
   The CLI will guide you through the necessary configuration steps:
   - **Base URL**: Enter the endpoint URL of your compatible provider.
   - **Authentication**: Securely input your API key.
   - **Model Mapping**: Define which OpenAI-compatible models should be aliased to Claude's internal identifiers (`opus`, `sonnet`, `haiku`).

3. **Operational State:**
   Once configured, the adapter will start a local proxy server. Claude Code is automatically reconfigured to route traffic through this local endpoint.

The adapter generates a private proxy token on first run. Existing installations are migrated automatically and their adapter-managed Claude settings are updated. Restart Claude Code after upgrading so it reads the new token.

---

## Configuration

### CLI Options

The CLI accepts several flags to customize runtime behavior:

| Option                 | Description                                   | Default |
| ---------------------- | --------------------------------------------- | ------- |
| `-p, --port <port>`    | Specifies the port for the local proxy server | `3080`  |
| `-r, --reconfigure`    | Forces the specific reconfiguration workflow  | `false` |
| `--no-claude-settings` | Skip updating Claude Code settings files      | `false` |
| `-V, --version`        | Output the current version information        | â€”       |
| `-h, --help`           | Display available commands and options        | â€”       |

### Model Mapping Configuration

The core of the adapter's flexibility lies in its ability to map Claude's expected model tiers to arbitrary upstream models. This allows you to substitute, for example, a specialized coding model for `sonnet` or a high-speed inference model for `haiku`.

| Claude Tier | Intended Use Case | Example Mapping Strategy       |
| ----------- | ----------------- | ------------------------------ |
| `opus`      | Complex reasoning | `gpt-5.2-codex`, `glm-4.7`     |
| `sonnet`    | Balanced tasks    | `deepseek-3.2`, `minimax-m2.1` |
| `haiku`     | Low-latency ops   | `gpt-5-mini`, `gpt-oss-120b`   |

### Keyless / Anonymous Upstreams

Some gateways serve free-tier models anonymously and reject placeholder credentials with 401. Leave `apiKey` empty (`""`) to run in keyless mode: no `Authorization` header is sent upstream, while tier model mapping and proxy security stay fully active.

```json
{
  "baseUrl": "https://your-gateway.example/v1",
  "apiKey": "",
  "models": {
    "opus": "free-model-large",
    "sonnet": "free-model-balanced",
    "haiku": "free-model-fast"
  }
}
```

Incoming Claude Code model names (including dated releases and background-task ids such as `claude-3-5-haiku-*`) are resolved to the configured tiers before dispatch, so raw ids never leak upstream.

### Local Security

Claude Adapter is intentionally loopback-only: it binds to `127.0.0.1`, does not expose a LAN mode, and does not enable browser CORS. `/v1/messages` accepts either `Authorization: Bearer <proxyAuthToken>` or `x-api-key: <proxyAuthToken>`. The CLI creates and manages this token automatically.

On POSIX systems, adapter directories and credential-bearing files are restricted to the current user. Windows installations rely on the current user's profile ACLs; operating-system keychain storage is not currently used. Complete upstream error response bodies are not written to local logs.

---

## API Reference

### Programmatic Integration

For users wishing to embed the adapter within larger Node.js applications, the package exports its core server factory:

```typescript
import { createServer, ActiveAdapterConfig } from 'claude-adapter';

const config: ActiveAdapterConfig = {
  baseUrl: 'https://api.openai.com/v1',
  apiKey: process.env.OPENAI_API_KEY!,
  proxyAuthToken: process.env.CLAUDE_ADAPTER_AUTH_TOKEN!,
  models: {
    opus: 'gpt-5.2-codex-max',
    sonnet: 'gpt-5.2-codex',
    haiku: 'gpt-5-mini',
  },
};

// Instantiate the proxy server
const server = createServer(config);

// Start listening on a specific port
await server.start(3080);

console.log('Proxy running on http://127.0.0.1:3080');
```

> **Note**: Programmatic callers must supply a non-empty `proxyAuthToken` and send it on every `/v1/messages` request. The standalone CLI generates and persists this value automatically.

### Transformation Utilities

The underlying conversion logic is also exposed as standalone functions for custom implementations:

```typescript
import { convertRequestToOpenAI, convertResponseToAnthropic } from 'claude-adapter';

// Transform an incoming Anthropic request payload
const openaiRequest = convertRequestToOpenAI(anthropicRequest, 'target-model-name');

// Transform an OpenAI response payload back to Anthropic format
const anthropicResponse = convertResponseToAnthropic(openaiResponse, 'original-model-name');
```

For detailed type definitions and function signatures, please consult the [API Documentation](./docs/API.md).

---

## Supported Features

| Feature Capability    | Support Status | Implementation Notes       |
| --------------------- | :------------: | -------------------------- |
| Text Generation       |       âœ…       | Full fidelity              |
| System Prompts        |       âœ…       | Mapped to 'system' role    |
| Real-time Streaming   |       âœ…       | SSE event translation      |
| Tool/Function Calling |       âœ…       | Bidirectional mapping      |
| Context Preservation  |       âœ…       | Multi-turn history support |
| Token Limits          |       âœ…       | Parameter pass-through     |
| Sampling (Temp/Top P) |       âœ…       | Parameter pass-through     |
| Stop Sequences        |       âœ…       | Mapped to API equivalent   |
| Multimodal (Vision)   |       ðŸ”œ       | Implementation roadmap     |

---

## Troubleshooting

### Common issues and Resolutions

<details>
<summary><strong>EADDRINUSE: Port collision</strong></summary>

If the default port `3080` is occupied by another process, launch the adapter on an alternative port:

```bash
claude-adapter --port 3000
```

</details>

<details>
<summary><strong>Authentication Failures</strong></summary>

An immediate local `401` means Claude Code's proxy token does not match `proxyAuthToken` in `~/.claude-adapter/config.json`. Restart Claude Code after upgrading so it reloads the adapter-managed settings. If the mismatch remains, rerun the configuration workflow to refresh those settings:

```bash
claude-adapter --reconfigure
```

Authentication errors returned after a request reaches the upstream provider usually indicate that the provider API key is invalid or expired. Reconfigure the adapter with a valid provider key in that case.

</details>

<details>
<summary><strong>Connection Refused</strong></summary>

Ensure the proxy server is running in a terminal window. Check your `~/.claude/settings.json` to verify the `ANTHROPIC_BASE_URL` is pointing to the correct local address (e.g., `http://127.0.0.1:3080`).

</details>

<details>
<summary><strong>Manual Configuration Mode</strong></summary>

To run the adapter without modifying Claude Code's settings, use `--no-claude-settings`:

```bash
claude-adapter --no-claude-settings
```

The token is intentionally not printed. Copy `proxyAuthToken` from `~/.claude-adapter/config.json`, then manually set the matching values in `~/.claude/settings.json`:

```json
{
  "env": {
    "ANTHROPIC_BASE_URL": "http://127.0.0.1:3080",
    "ANTHROPIC_AUTH_TOKEN": "<proxyAuthToken from config.json>"
  }
}
```

</details>

---

## Development

To contribute to the codebase or build from source:

```bash
# Clone the repository
git clone https://github.com/shantoislamdev/claude-adapter.git
cd claude-adapter

# Install dependencies
npm install

# Start the development server with hot-reload
npm run dev

# Execute the test suite
npm test

# Compile TypeScript to JavaScript for production
npm run build
```

Please refer to [CONTRIBUTING.md](./CONTRIBUTING.md) for comprehensive contribution guidelines.

---

## License

This project is licensed under the **MIT License**. For full terms and conditions, please see the [LICENSE](./LICENSE) file.

---

<div align="center">

**[Report Bug](https://github.com/shantoislamdev/claude-adapter/issues)** â€¢
**[Request Feature](https://github.com/shantoislamdev/claude-adapter/issues)** â€¢
**[Documentation](./docs/)**

Made with â¤ï¸ by [Shanto Islam](https://shantoislamdev.web.app/)

</div>
