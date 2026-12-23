# API Reference

Complete API documentation for **Claude Adapter** — _Adapt any model for Claude Code_.

## Endpoints

### POST /v1/messages

The main API endpoint that accepts Anthropic Messages API requests and proxies them to an OpenAI-compatible backend.

**Request Headers:**

```
Content-Type: application/json
Authorization: Bearer <proxyAuthToken>
```

`x-api-key: <proxyAuthToken>` is also accepted. Authentication is required for
`/v1/messages`; `/health` remains unauthenticated on loopback.

**Request Body:**

```typescript
{
  model: string;           // Required: Upstream model name (passed through)
  max_tokens: number;      // Required: Positive integer maximum tokens in response
  messages: Message[];     // Required: Array of conversation messages
  system?: string | AnthropicSystemContent[]; // Optional: String or text blocks
  temperature?: number;    // Optional: 0-1, sampling temperature
  top_p?: number;          // Optional: 0-1, nucleus sampling
  stream?: boolean;        // Optional: Enable streaming responses
  stop_sequences?: string[]; // Optional: Stop sequences
  tools?: Tool[];          // Optional: Each tool needs name and input_schema
  tool_choice?: ToolChoice; // Optional: Tool selection preference
}
```

`max_tokens` must be a positive integer. `system` must be a string or an array of `{ type: 'text', text: string }` blocks. Each tool requires a non-empty `name` and an object `input_schema`; `description` is optional and, when provided, must be a string.

**Message Format:**

```typescript
{
  role: string;                         // Unknown string roles are accepted
  content?: string | ContentBlock[];    // Missing content is skipped during conversion
}
```

Unknown roles are mapped to `assistant` for forward compatibility with Claude Code hook and attachment messages. If every message is skipped because its content is missing, conversion fails locally with a controlled error instead of forwarding an empty message list.

**Response (Non-streaming):**

```typescript
{
  id: string;
  type: 'message';
  role: 'assistant';
  content: ContentBlock[];
  model: string;
  stop_reason: 'end_turn' | 'max_tokens' | 'stop_sequence' | 'tool_use' | null;
  stop_sequence: string | null;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number;
  };
}
```

**Response (Streaming):**
Server-Sent Events (SSE) with the following event types:

- `message_start` - Initial message metadata
- `content_block_start` - Start of a content block
- `content_block_delta` - Content update
- `content_block_stop` - End of a content block
- `message_delta` - Final message metadata with stop_reason
- `message_stop` - Stream complete

An upstream `finish_reason` of `length` maps to `max_tokens` in both streaming and non-streaming responses. In XML tool-calling mode, both response modes parse `<tool_code name="...">...</tool_code>` blocks into `tool_use` content, and ` thinking` blocks are excluded from text output.

---

### GET /health

Health check endpoint.

**Response:**

```json
{
  "status": "ok",
  "adapter": "claude-adapter"
}
```

---

## Converter Functions

### convertRequestToOpenAI

Converts an Anthropic Messages API request to OpenAI Chat Completions format.

```typescript
import { convertRequestToOpenAI } from 'claude-adapter';

const openaiRequest = convertRequestToOpenAI(anthropicRequest, 'gpt-4');
```

**Parameters:**

- `anthropicRequest: AnthropicMessageRequest` - The incoming request
- `targetModel: string` - The OpenAI model to use

**Returns:** `OpenAIChatRequest`

---

### convertResponseToAnthropic

Converts an OpenAI Chat Completion response to Anthropic format.

```typescript
import { convertResponseToAnthropic } from 'claude-adapter';

const anthropicResponse = convertResponseToAnthropic(openaiResponse, 'claude-4-opus');
```

**Parameters:**

- `openaiResponse: OpenAIChatResponse` - The OpenAI response
- `originalModelRequested: string` - Model name to include in response

**Returns:** `AnthropicMessageResponse`

---

### convertXmlResponseToAnthropic

Converts an OpenAI Chat Completion response produced in XML tool-calling mode to Anthropic format, extracting `<tool_code>` blocks into `tool_use` content blocks.

```typescript
import { convertXmlResponseToAnthropic } from 'claude-adapter';

const anthropicResponse = convertXmlResponseToAnthropic(openaiResponse, 'claude-4-opus');
```

**Parameters:**

- `openaiResponse: OpenAIChatResponse` - The OpenAI response
- `originalModelRequested: string` - Model name to include in response

**Returns:** `AnthropicMessageResponse`

---

### streamOpenAIToAnthropic

Transforms an OpenAI streaming response to Anthropic SSE format.

```typescript
import { streamOpenAIToAnthropic } from 'claude-adapter';

await streamOpenAIToAnthropic(openaiStream, fastifyReply, 'claude-4-opus');
```

---

## Error Responses

All errors follow Anthropic's error format:

```json
{
  "error": {
    "type": "invalid_request_error",
    "message": "Description of the error"
  }
}
```

**Error Types:**
| Status Code | Error Type |
| ----------- | ----------------------- |
| 400 | `invalid_request_error` |
| 401 | `authentication_error` |
| 403 | `permission_error` |
| 404 | `not_found_error` |
| 429 | `rate_limit_error` |
| 500 | `api_error` |
| 502 | `api_error` |

Caught statuses are forwarded only when they are integers in the `400–599` range; all other caught status values are normalized to `500`. A `502` is returned when an upstream non-streaming response has no usable completion choice or message. If only upstream usage data is absent, the completion is returned with zero-valued usage fields and no fabricated usage record is written locally.

---

## Configuration Types

```typescript
interface AdapterConfig {
  baseUrl: string; // OpenAI-compatible API base URL
  apiKey: string; // API key for authentication
  proxyAuthToken?: string; // Added automatically when migrating stored CLI config
  models: {
    opus: string; // Model for Claude Opus requests
    sonnet: string; // Model for Claude Sonnet requests
    haiku: string; // Model for Claude Haiku requests
  };
}

interface ActiveAdapterConfig extends AdapterConfig {
  proxyAuthToken: string; // Required before starting the proxy server
}
```

---

## Example Usage

```typescript
import { createServer, type ActiveAdapterConfig } from 'claude-adapter';

const config: ActiveAdapterConfig = {
  baseUrl: 'https://api.openai.com/v1',
  apiKey: process.env.OPENAI_API_KEY!,
  proxyAuthToken: process.env.CLAUDE_ADAPTER_AUTH_TOKEN!,
  models: {
    opus: 'gpt-4-turbo',
    sonnet: 'gpt-4',
    haiku: 'gpt-3.5-turbo',
  },
};

const server = createServer(config);
await server.start(3080);

// Server accepts authenticated Anthropic requests at http://127.0.0.1:3080.
// Send proxyAuthToken as Authorization: Bearer <token> or x-api-key: <token>.
```

The server always binds to `127.0.0.1`. Browser CORS and LAN listening are intentionally unsupported. `GET /health` is available without authentication on loopback; `POST /v1/messages` requires the configured proxy token.
