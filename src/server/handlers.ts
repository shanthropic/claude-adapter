// Proxy server request handlers
import { FastifyRequest, FastifyReply } from 'fastify';
import OpenAI from 'openai';
import { AnthropicMessageRequest } from '../types/anthropic';
import { ActiveAdapterConfig } from '../types/config';
import { timingSafeEqual } from 'crypto';
import { convertRequestToOpenAI } from '../converters/request';
import { createUpstreamClient, isAzureOpenAIEndpoint, resolveUpstreamModel } from '../utils/provider';
import { convertResponseToAnthropic, createErrorResponse } from '../converters/response';
import { streamOpenAIToAnthropic } from '../converters/streaming';
import { streamXmlOpenAIToAnthropic } from '../converters/xmlStreaming';
import { validateAnthropicRequest, formatValidationErrors } from '../utils/validation';
import { logger, RequestLogger } from '../utils/logger';
import { recordUsage } from '../utils/tokenUsage';
import { recordError } from '../utils/errorLog';

// Request ID counter for unique identification
let requestIdCounter = 0;

function generateRequestId(): string {
  requestIdCounter++;
  const timestamp = Date.now().toString(36);
  const counter = requestIdCounter.toString(36).padStart(4, '0');
  return `req_${timestamp}_${counter}`;
}

function matchesProxyToken(value: string | string[] | undefined, expectedToken: string): boolean {
  if (typeof value !== 'string') {
    return false;
  }

  const received = Buffer.from(value);
  const expected = Buffer.from(expectedToken);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

function isAuthenticated(request: FastifyRequest, expectedToken: string): boolean {
  const authorization = request.headers.authorization;
  if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
    return matchesProxyToken(authorization.slice('Bearer '.length), expectedToken);
  }

  return matchesProxyToken(request.headers['x-api-key'], expectedToken);
}

/**
 * Handle POST /v1/messages requests
 */
export function createMessagesHandler(config: ActiveAdapterConfig) {
  const isAzure = isAzureOpenAIEndpoint(config.baseUrl);
  const openai = createUpstreamClient(config);

  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const requestId = generateRequestId();
    const log = logger.withRequestId(requestId);

    // Add request ID to response headers for client tracing
    reply.header('X-Request-Id', requestId);

    if (!isAuthenticated(request, config.proxyAuthToken)) {
      const errorResponse = createErrorResponse(
        new Error('Invalid proxy authentication token'),
        401
      );
      reply.code(401).send({ error: errorResponse.error });
      return;
    }

    try {
      // Validate request before processing
      const validation = validateAnthropicRequest(request.body);
      if (!validation.valid) {
        const errorMessage = formatValidationErrors(validation.errors);
        log.warn('Invalid request', { errors: validation.errors });
        const errorResponse = createErrorResponse(new Error(errorMessage), 400);
        reply.code(400).send({ error: errorResponse.error });
        return;
      }

      const anthropicRequest = request.body as AnthropicMessageRequest;
      // Claude Code emits raw tier ids (dated sonnets, haiku background
      // models, opus releases) depending on the caller; resolve them to the
      // configured upstream mappings instead of passing names through.
      const targetModel = resolveUpstreamModel(anthropicRequest.model, config.models);
      const isStreaming = anthropicRequest.stream ?? false;

      log.info(`→ ${targetModel} [sent]`);

      // Determine tool calling style from config
      const toolStyle = config.toolFormat || 'native';

      // Convert request to OpenAI format
      const openaiRequest = convertRequestToOpenAI(
        anthropicRequest,
        targetModel,
        toolStyle,
        isAzure
      );

      // Log tool calling mode when tools are present
      if (toolStyle === 'xml' && anthropicRequest.tools?.length) {
        log.info(`Using XML tool calling mode (${anthropicRequest.tools.length} tools)`);
      }

      if (isStreaming) {
        if (toolStyle === 'xml') {
          await handleXmlStreamingRequest(
            openai,
            openaiRequest,
            reply,
            anthropicRequest.model,
            config.baseUrl,
            log
          );
        } else {
          await handleStreamingRequest(
            openai,
            openaiRequest,
            reply,
            anthropicRequest.model,
            config.baseUrl,
            log
          );
        }
      } else {
        await handleNonStreamingRequest(
          openai,
          openaiRequest,
          reply,
          anthropicRequest.model,
          config.baseUrl,
          log
        );
      }

      log.info(`← ${targetModel} [received]`);
    } catch (error) {
      const body = request.body as any;
      handleError(error as Error, reply, log, {
        requestId,
        provider: config.baseUrl,
        modelName: body?.model ?? 'unknown',
        streaming: body?.stream ?? false,
      });
    }
  };
}

/**
 * Handle non-streaming API request
 */
async function handleNonStreamingRequest(
  openai: OpenAI,
  openaiRequest: any,
  reply: FastifyReply,
  originalModel: string,
  provider: string,
  log: RequestLogger
): Promise<void> {
  log.debug('Making non-streaming request');

  const response = await openai.chat.completions.create({
    ...openaiRequest,
    stream: false,
  });

  log.debug('Response received', {
    finishReason: response.choices[0]?.finish_reason,
    usage: response.usage,
  });

  // Record token usage
  if (response.usage) {
    recordUsage({
      provider,
      modelName: originalModel,
      model: response.model,
      inputTokens: response.usage.prompt_tokens,
      outputTokens: response.usage.completion_tokens,
      cachedInputTokens: response.usage.prompt_tokens_details?.cached_tokens,
      streaming: false,
    });
  }

  const anthropicResponse = convertResponseToAnthropic(response as any, originalModel);
  reply.send(anthropicResponse);
}

/**
 * Handle streaming API request
 */
async function handleStreamingRequest(
  openai: OpenAI,
  openaiRequest: any,
  reply: FastifyReply,
  originalModel: string,
  provider: string,
  log: RequestLogger
): Promise<void> {
  log.debug('Making streaming request');

  const stream = await openai.chat.completions.create({
    ...openaiRequest,
    stream: true,
  } as OpenAI.ChatCompletionCreateParamsStreaming);

  reply.hijack();
  await streamOpenAIToAnthropic(stream as any, reply, originalModel, provider);
  log.debug('Streaming completed');
}

/**
 * Handle XML streaming API request (for models without native tool calling)
 */
async function handleXmlStreamingRequest(
  openai: OpenAI,
  openaiRequest: any,
  reply: FastifyReply,
  originalModel: string,
  provider: string,
  log: RequestLogger
): Promise<void> {
  log.debug('Making XML streaming request (experimental)');

  const stream = await openai.chat.completions.create({
    ...openaiRequest,
    stream: true,
  } as OpenAI.ChatCompletionCreateParamsStreaming);

  reply.hijack();
  await streamXmlOpenAIToAnthropic(stream as any, reply, originalModel, provider);
  log.debug('XML streaming completed');
}

/**
 * Handle errors and send appropriate response
 */
function handleError(
  caughtError: unknown,
  reply: FastifyReply,
  log: RequestLogger,
  context?: { requestId: string; provider: string; modelName: string; streaming: boolean }
): void {
  const error =
    caughtError instanceof Error
      ? caughtError
      : new Error(typeof caughtError === 'string' ? caughtError : 'Unknown request failure');
  const rawStatus =
    typeof caughtError === 'object' && caughtError !== null && 'status' in caughtError
      ? (caughtError as { status?: unknown }).status
      : undefined;
  const statusCode =
    typeof rawStatus === 'number' &&
    Number.isInteger(rawStatus) &&
    rawStatus >= 400 &&
    rawStatus <= 599
      ? rawStatus
      : 500;

  log.error('Request failed', error, { statusCode });

  // Record error to file if context is available
  if (context) {
    recordError(error, context);
  }

  const errorResponse = createErrorResponse(error, statusCode);
  reply.code(errorResponse.status).send({ error: errorResponse.error });
}
