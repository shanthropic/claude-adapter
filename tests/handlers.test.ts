// Tests for request handler utilities
import { FastifyReply } from 'fastify';

// Mock file storage utilities to prevent tests from writing to real files
jest.mock('../src/utils/tokenUsage', () => ({
  recordUsage: jest.fn(),
}));

jest.mock('../src/utils/errorLog', () => ({
  recordError: jest.fn(),
}));

// Mock OpenAI
const mockCreateChatCompletion = jest.fn();
const mockOpenAI = jest.fn().mockImplementation(() => ({
  chat: {
    completions: {
      create: mockCreateChatCompletion,
    },
  },
}));

jest.mock('openai', () => {
  return {
    __esModule: true,
    default: mockOpenAI,
  };
});

// Mock converters to isolate handler logic
jest.mock('../src/converters/request', () => ({
  convertRequestToOpenAI: jest.fn().mockReturnValue({ model: 'gpt-4', messages: [] }),
}));

jest.mock('../src/converters/response', () => ({
  convertResponseToAnthropic: jest.fn((response: any) => {
    if (!response?.choices?.[0]?.message) {
      throw Object.assign(new Error('Upstream response did not include a completion choice'), {
        status: 502,
      });
    }
    return {
      id: 'msg_123',
      type: 'message',
      role: 'assistant',
      content: [{ type: 'text', text: 'Hello' }],
      model: 'claude-3-opus-20240229',
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5 },
    };
  }),
  UpstreamResponseError: jest.requireActual('../src/converters/response').UpstreamResponseError,
  createErrorResponse: jest.requireActual('../src/converters/response').createErrorResponse,
}));

jest.mock('../src/converters/streaming', () => ({
  streamOpenAIToAnthropic: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../src/converters/xmlStreaming', () => ({
  streamXmlOpenAIToAnthropic: jest.fn().mockResolvedValue(undefined),
}));

// Import the handlers module to test generateRequestId
// We need to access internal functions, so we'll test through the exported module
const handlersModule = require('../src/server/handlers');

describe('Request Handlers', () => {
  describe('createMessagesHandler', () => {
    it('should create a handler function', () => {
      const config = {
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'test-key',
        models: {
          opus: 'gpt-4',
          sonnet: 'gpt-3.5-turbo',
          haiku: 'gpt-3.5-turbo',
        },
        proxyAuthToken: 'test-proxy-token',
      };

      const handler = handlersModule.createMessagesHandler(config);
      expect(typeof handler).toBe('function');
    });

    it('should handle validation errors', async () => {
      const config = {
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'test-key',
        models: { opus: 'gpt-4', sonnet: 'gpt-4', haiku: 'gpt-4' },
        proxyAuthToken: 'test-proxy-token',
      };

      const handler = handlersModule.createMessagesHandler(config);

      // Mock request with invalid body (missing required fields)
      const mockRequest = {
        body: { invalid: 'request' },
        headers: { authorization: 'Bearer test-proxy-token' },
      };

      let responseCode: number = 0;
      let responseBody: any = null;

      const mockReply = {
        header: jest.fn().mockReturnThis(),
        hijack: jest.fn().mockReturnThis(),
        code: jest.fn().mockImplementation((code: number) => {
          responseCode = code;
          return mockReply;
        }),
        send: jest.fn().mockImplementation((body: any) => {
          responseBody = body;
          return mockReply;
        }),
      } as unknown as FastifyReply;

      await handler(mockRequest, mockReply);

      expect(responseCode).toBe(400);
      expect(responseBody.error).toBeDefined();
    });

    it.each([
      ['missing credentials', {}],
      ['malformed authorization', { authorization: 'test-proxy-token' }],
      ['wrong bearer token', { authorization: 'Bearer wrong-token' }],
      ['wrong x-api-key', { 'x-api-key': 'wrong-token' }],
    ])('should reject %s without forwarding', async (_label, headers) => {
      jest.clearAllMocks();
      const handler = handlersModule.createMessagesHandler({
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'test-key',
        models: { opus: 'gpt-4', sonnet: 'gpt-4', haiku: 'gpt-4' },
        proxyAuthToken: 'test-proxy-token',
      });
      const mockReply = {
        header: jest.fn().mockReturnThis(),
        code: jest.fn().mockReturnThis(),
        send: jest.fn().mockReturnThis(),
      };

      await handler(
        {
          headers,
          body: {
            model: 'claude-test',
            max_tokens: 10,
            messages: [{ role: 'user', content: 'test' }],
          },
        },
        mockReply
      );

      expect(mockReply.code).toHaveBeenCalledWith(401);
      expect(mockCreateChatCompletion).not.toHaveBeenCalled();
    });
  });

  describe('Request ID generation', () => {
    it('should generate whitespace-free request IDs', async () => {
      const config = {
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'test-key',
        models: { opus: 'gpt-4', sonnet: 'gpt-4', haiku: 'gpt-4' },
        proxyAuthToken: 'test-proxy-token',
      };
      const handler = handlersModule.createMessagesHandler(config);
      const mockReply = {
        header: jest.fn().mockReturnThis(),
        code: jest.fn().mockReturnThis(),
        send: jest.fn().mockReturnThis(),
      };

      await handler(
        {
          body: {},
          headers: { authorization: 'Bearer test-proxy-token' },
        },
        mockReply
      );

      const requestId = mockReply.header.mock.calls.find((call) => call[0] === 'X-Request-Id')![1];
      expect(requestId).toMatch(/^req_[a-z0-9]+_[a-z0-9]+$/);
      expect(requestId).toBe(requestId.trim());
    });
  });
});

describe('Error Response Handling', () => {
  it('should handle OpenAI API errors gracefully', async () => {
    const config = {
      baseUrl: 'https://invalid-url-that-will-fail.example.com',
      apiKey: 'invalid-key',
      models: { opus: 'gpt-4', sonnet: 'gpt-4', haiku: 'gpt-4' },
      proxyAuthToken: 'test-proxy-token',
    };

    const handler = handlersModule.createMessagesHandler(config);

    const mockRequest = {
      body: {
        model: 'claude-4-opus',
        max_tokens: 100,
        messages: [{ role: 'user', content: 'test' }],
      },
      headers: { authorization: 'Bearer test-proxy-token' },
    };

    let responseCode: number = 0;
    let responseBody: any = null;

    const mockReply = {
      header: jest.fn().mockReturnThis(),
      hijack: jest.fn().mockReturnThis(),
      code: jest.fn().mockImplementation((code: number) => {
        responseCode = code;
        return mockReply;
      }),
      send: jest.fn().mockImplementation((body: any) => {
        responseBody = body;
        return mockReply;
      }),
    } as unknown as FastifyReply;

    // This will fail due to invalid URL, testing error handling path
    await handler(mockRequest, mockReply);

    // Should return an error response
    expect(responseCode).toBeGreaterThanOrEqual(400);
    expect(responseBody.error).toBeDefined();
  });

  it('should normalize an invalid upstream status to 500', async () => {
    jest.clearAllMocks();
    mockCreateChatCompletion.mockRejectedValue(
      Object.assign(new Error('Invalid status'), { status: '503' })
    );
    const handler = handlersModule.createMessagesHandler({
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'test-key',
      models: { opus: 'gpt-4', sonnet: 'gpt-4', haiku: 'gpt-4' },
      proxyAuthToken: 'test-proxy-token',
    });
    const mockReply = {
      header: jest.fn().mockReturnThis(),
      code: jest.fn().mockReturnThis(),
      send: jest.fn().mockReturnThis(),
    };

    await handler(
      {
        headers: { authorization: 'Bearer test-proxy-token' },
        body: {
          model: 'claude-test',
          max_tokens: 10,
          messages: [{ role: 'user', content: 'test' }],
        },
      },
      mockReply
    );

    expect(mockReply.code).toHaveBeenCalledWith(500);
  });

  it.each([
    ['a string rejection', 'provider disconnected', 500],
    ['an object rejection', { reason: 'provider disconnected' }, 500],
    ['a valid upstream status', Object.assign(new Error('Unavailable'), { status: 503 }), 503],
  ])('should normalize %s safely', async (_label, rejection, expectedStatus) => {
    jest.clearAllMocks();
    mockCreateChatCompletion.mockRejectedValue(rejection);
    const handler = handlersModule.createMessagesHandler({
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'test-key',
      models: { opus: 'gpt-4', sonnet: 'gpt-4', haiku: 'gpt-4' },
      proxyAuthToken: 'test-proxy-token',
    });
    const mockReply = {
      header: jest.fn().mockReturnThis(),
      code: jest.fn().mockReturnThis(),
      send: jest.fn().mockReturnThis(),
    };

    await handler(
      {
        headers: { authorization: 'Bearer test-proxy-token' },
        body: {
          model: 'claude-test',
          max_tokens: 10,
          messages: [{ role: 'user', content: 'test' }],
        },
      },
      mockReply
    );

    expect(mockReply.code).toHaveBeenCalledWith(expectedStatus);
  });

  describe('Successful Requests', () => {
    const config = {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'test-key',
      models: { opus: 'gpt-4' },
      proxyAuthToken: 'test-proxy-token',
    };

    const mockRequestBase = {
      model: 'claude-3-opus-20240229',
      max_tokens: 100,
      messages: [{ role: 'user', content: 'Hello' }],
    };

    let mockReply: any;

    beforeEach(() => {
      jest.clearAllMocks();
      mockReply = {
        header: jest.fn().mockReturnThis(),
        hijack: jest.fn().mockReturnThis(),
        code: jest.fn().mockReturnThis(),
        send: jest.fn().mockReturnThis(),
      };
    });

    it('should handle non-streaming request', async () => {
      const handler = handlersModule.createMessagesHandler(config);

      mockCreateChatCompletion.mockResolvedValue({
        id: 'chatcmpl-123',
        choices: [{ finish_reason: 'stop', message: { content: 'Hello' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
        model: 'gpt-4',
      });

      await handler(
        {
          body: { ...mockRequestBase, stream: false },
          headers: { authorization: 'Bearer test-proxy-token' },
        },
        mockReply
      );

      expect(mockCreateChatCompletion).toHaveBeenCalledWith(
        expect.objectContaining({
          stream: false,
        })
      );
      expect(mockReply.send).toHaveBeenCalled();
    });

    it('should parse XML tool calls in non-streaming mode', async () => {
      const handler = handlersModule.createMessagesHandler({
        ...config,
        toolFormat: 'xml' as const,
      });
      mockCreateChatCompletion.mockResolvedValue({
        id: 'chatcmpl-xml',
        choices: [
          {
            finish_reason: 'stop',
            message: { content: 'Before. <tool_code name="read">{"path":"a"}</tool_code> After.' },
          },
        ],
        model: 'gpt-4',
      });

      await handler(
        {
          body: { ...mockRequestBase, stream: false, tools: [{ name: 'read', input_schema: {} }] },
          headers: { authorization: 'Bearer test-proxy-token' },
        },
        mockReply
      );

      const response = mockReply.send.mock.calls[0][0];
      expect(response.content.map((block: any) => block.type)).toEqual([
        'text',
        'tool_use',
        'text',
      ]);
      expect(response.content[1]).toMatchObject({ name: 'read', input: { path: 'a' } });
      expect(response.stop_reason).toBe('tool_use');
    });

    it('should return 502 for an upstream response with no choices', async () => {
      const handler = handlersModule.createMessagesHandler(config);
      mockCreateChatCompletion.mockResolvedValue({ id: 'chatcmpl-empty', choices: [] });

      await handler(
        {
          body: { ...mockRequestBase, stream: false },
          headers: { authorization: 'Bearer test-proxy-token' },
        },
        mockReply
      );

      expect(mockReply.code).toHaveBeenCalledWith(502);
    });

    it('should handle streaming request', async () => {
      const handler = handlersModule.createMessagesHandler(config);

      // Mock streaming response (async iterator)
      const mockStream = {
        [Symbol.asyncIterator]: async function* () {
          yield { choices: [{ delta: { content: 'He' } }] };
          yield { choices: [{ delta: { content: 'llo' } }] };
        },
      };
      mockCreateChatCompletion.mockResolvedValue(mockStream);

      const streamOpenAIToAnthropic =
        require('../src/converters/streaming').streamOpenAIToAnthropic;

      await handler(
        {
          body: { ...mockRequestBase, stream: true },
          headers: { authorization: 'Bearer test-proxy-token' },
        },
        mockReply
      );

      expect(mockCreateChatCompletion).toHaveBeenCalledWith(
        expect.objectContaining({
          stream: true,
        })
      );
      expect(streamOpenAIToAnthropic).toHaveBeenCalled();
      expect(mockReply.hijack).toHaveBeenCalledTimes(1);
    });

    it('should handle XML tool calling mode', async () => {
      const xmlConfig = { ...config, toolFormat: 'xml' as const };
      const handler = handlersModule.createMessagesHandler(xmlConfig);

      const req = {
        ...mockRequestBase,
        stream: true,
        tools: [{ name: 'test_tool', description: 'test', input_schema: {} }],
      };

      const mockStream = {
        [Symbol.asyncIterator]: async function* () {
          yield {};
        },
      };
      mockCreateChatCompletion.mockResolvedValue(mockStream);
      const streamXmlOpenAIToAnthropic =
        require('../src/converters/xmlStreaming').streamXmlOpenAIToAnthropic;

      await handler(
        { body: req, headers: { authorization: 'Bearer test-proxy-token' } },
        mockReply
      );

      expect(streamXmlOpenAIToAnthropic).toHaveBeenCalled();
      expect(mockReply.hijack).toHaveBeenCalledTimes(1);
    });

    it('should log info when non-streaming request completes', async () => {
      const handler = handlersModule.createMessagesHandler(config);
      mockCreateChatCompletion.mockResolvedValue({
        id: 'chatcmpl-123',
        choices: [{ finish_reason: 'stop', message: { content: 'Hello' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
        model: 'gpt-4',
      });

      await handler(
        {
          body: { ...mockRequestBase, stream: false },
          headers: { authorization: 'Bearer test-proxy-token' },
        },
        mockReply
      );
      // Verify no error was thrown and function completed
      expect(mockReply.send).toHaveBeenCalled();
    });

    it('should skip usage recording when upstream usage is absent', async () => {
      const handler = handlersModule.createMessagesHandler(config);
      const recordUsage = require('../src/utils/tokenUsage').recordUsage;
      mockCreateChatCompletion.mockResolvedValue({
        id: 'chatcmpl-no-usage',
        choices: [{ finish_reason: 'stop', message: { content: 'Hello' } }],
        model: 'gpt-4',
      });

      await handler(
        {
          body: { ...mockRequestBase, stream: false },
          headers: { authorization: 'Bearer test-proxy-token' },
        },
        mockReply
      );

      expect(recordUsage).not.toHaveBeenCalled();
    });
  });
});
