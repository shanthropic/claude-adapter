// XML Streaming Converter: OpenAI text stream → Anthropic SSE with XML tool call detection
// Uses buffered approach: accumulates complete tool calls before emitting

import { FastifyReply } from 'fastify';
import { Stream } from 'openai/streaming';
import { OpenAIStreamChunk } from '../types/openai';
import { generateToolUseId } from './tools';
import { recordUsage } from '../utils/tokenUsage';
import { recordError } from '../utils/errorLog';

interface BufferedState {
    messageId: string;
    model: string;
    responseModel: string;
    provider: string;
    contentBlockIndex: number;
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens: number;
    finishReason: string | null;
    hasStarted: boolean;
    buffer: string;  // Accumulates all text
    toolCallsEmitted: number;  // Count of tool calls emitted
}

// Regex patterns
const TOOL_CODE_PATTERN = /<tool_code\s+name\s*=\s*"([^"]+)"\s*>([\s\S]*?)<\/\s*tool_code\s*>/i;
const NESTED_TOOL_PATTERN = /<tool\s+name="[^"]*">\s*/g;
const CLOSE_TOOL_PATTERN = /<\/tool>\s*/g;

/**
 * Transform OpenAI streaming response (with XML tool calls) to Anthropic SSE format.
 * Uses BUFFERED approach: waits for complete tool calls before emitting.
 */
export async function streamXmlOpenAIToAnthropic(
    openaiStream: Stream<OpenAIStreamChunk>,
    reply: FastifyReply,
    originalModel: string,
    provider: string = ''
): Promise<void> {
    const state: BufferedState = {
        messageId: `msg_${Date.now().toString(36)}`,
        model: originalModel,
        responseModel: '',
        provider,
        contentBlockIndex: 0,
        inputTokens: 0,
        outputTokens: 0,
        cachedInputTokens: 0,
        finishReason: null,
        hasStarted: false,
        buffer: '',
        toolCallsEmitted: 0,
    };

    const raw = reply.raw;

    // Set SSE headers
    raw.setHeader('Content-Type', 'text/event-stream');
    raw.setHeader('Cache-Control', 'no-cache');
    raw.setHeader('Connection', 'keep-alive');
    raw.setHeader('X-Accel-Buffering', 'no');

    try {
        for await (const chunk of openaiStream) {
            processChunk(chunk, state, raw);
        }

        // Final flush - emit any remaining text
        flushRemainingContent(state, raw);
        finishStream(state, raw);
    } catch (error) {
        sendErrorEvent(normalizeStreamingError(error), state, raw);
    }
}

function normalizeStreamingError(error: unknown): Error {
    return error instanceof Error
        ? error
        : new Error(typeof error === 'string' ? error : 'Unknown streaming failure');
}

function processChunk(
    chunk: OpenAIStreamChunk,
    state: BufferedState,
    raw: any
): void {
    // Update usage if present
    if (chunk.usage) {
        state.inputTokens = chunk.usage.prompt_tokens;
        state.outputTokens = chunk.usage.completion_tokens;
        state.cachedInputTokens = chunk.usage.prompt_tokens_details?.cached_tokens ?? 0;
    }

    // Capture response model
    if (chunk.model && !state.responseModel) {
        state.responseModel = chunk.model;
    }

    const choice = chunk.choices?.[0];
    if (!choice) return;
    if (choice.finish_reason) {
        state.finishReason = choice.finish_reason;
    }

    // Send message_start on first chunk
    if (!state.hasStarted) {
        sendMessageStart(state, raw);
        state.hasStarted = true;
    }

    const textDelta = choice.delta?.content || '';
    if (!textDelta) return;

    // Add to buffer
    state.buffer += textDelta;

    // Process buffer for complete tool calls
    processBuffer(state, raw);
}

function processBuffer(state: BufferedState, raw: any): void {
    // Keep processing until no more complete tool calls are found
    while (true) {
        // Hide thinking content even while the block is still open. Preserve the
        // mapping so a visible match can be consumed from the original buffer.
        const { text: cleanBuffer, sourceIndexes } = removeThinkContent(state.buffer);

        // Check for complete tool call
        const toolMatch = cleanBuffer.match(TOOL_CODE_PATTERN);

        if (!toolMatch) {
            // No complete tool call found, exit loop
            break;
        }

        const [fullMatch, toolName, rawArgs] = toolMatch;
        const matchStart = cleanBuffer.indexOf(fullMatch);

        // Get text BEFORE the tool call
        const textBeforeTool = cleanBuffer.substring(0, matchStart);
        const cleanText = textBeforeTool.trim();

        // Emit text block if there's content
        if (cleanText.length > 0) {
            emitTextBlock(cleanText, state, raw);
        }

        // Clean and emit tool use block
        const cleanArgs = cleanToolArgs(rawArgs);
        emitToolUseBlock(toolName, cleanArgs, state, raw);

        // Update buffer: remove everything up to and including the tool call
        // We need to find the position in the ORIGINAL buffer (with think blocks)
        const lastMatchedCharacter = matchStart + fullMatch.length - 1;
        const originalMatchEnd = sourceIndexes[lastMatchedCharacter] + 1;
        state.buffer = state.buffer.substring(originalMatchEnd);
    }
}

function flushRemainingContent(state: BufferedState, raw: any): void {
    // Clean remaining buffer
    const cleanBuffer = removeThinkContent(state.buffer).text.trim();

    // Get any remaining text
    const remainingText = cleanBuffer.trim();

    if (remainingText.length > 0) {
        emitTextBlock(remainingText, state, raw);
    }
}

function removeThinkContent(source: string): { text: string; sourceIndexes: number[] } {
    let text = '';
    const sourceIndexes: number[] = [];
    let inThink = false;
    let index = 0;

    while (index < source.length) {
        if (!inThink && source.startsWith('<think>', index)) {
            inThink = true;
            index += '<think>'.length;
        } else if (inThink && source.startsWith('</think>', index)) {
            inThink = false;
            index += '</think>'.length;
        } else if (!inThink) {
            text += source[index];
            sourceIndexes.push(index);
            index++;
        } else {
            index++;
        }
    }

    return { text, sourceIndexes };
}

function cleanToolArgs(args: string): string {
    let cleaned = args;

    // Remove nested <tool name="..."> tags
    cleaned = cleaned.replace(NESTED_TOOL_PATTERN, '');

    // Remove </tool> closing tags
    cleaned = cleaned.replace(CLOSE_TOOL_PATTERN, '');

    // Remove any leading ToolName\n pattern
    cleaned = cleaned.replace(/^[A-Za-z_][A-Za-z0-9_]*\s*\n/, '');

    return cleaned.trim();
}

function emitTextBlock(text: string, state: BufferedState, raw: any): void {
    // Start text block
    const startEvent = {
        type: 'content_block_start',
        index: state.contentBlockIndex,
        content_block: { type: 'text', text: '' },
    };
    sendSSE(startEvent, raw);

    // Send text delta
    const deltaEvent = {
        type: 'content_block_delta',
        index: state.contentBlockIndex,
        delta: { type: 'text_delta', text },
    };
    sendSSE(deltaEvent, raw);

    // Stop text block
    const stopEvent = {
        type: 'content_block_stop',
        index: state.contentBlockIndex,
    };
    sendSSE(stopEvent, raw);

    state.contentBlockIndex++;
}

function emitToolUseBlock(toolName: string, args: string, state: BufferedState, raw: any): void {
    const toolId = generateToolUseId();

    // Start tool_use block
    const startEvent = {
        type: 'content_block_start',
        index: state.contentBlockIndex,
        content_block: {
            type: 'tool_use',
            id: toolId,
            name: toolName,
            input: {},
        },
    };
    sendSSE(startEvent, raw);

    // Send complete input as single delta
    const deltaEvent = {
        type: 'content_block_delta',
        index: state.contentBlockIndex,
        delta: {
            type: 'input_json_delta',
            partial_json: args,
        },
    };
    sendSSE(deltaEvent, raw);

    // Stop tool_use block
    const stopEvent = {
        type: 'content_block_stop',
        index: state.contentBlockIndex,
    };
    sendSSE(stopEvent, raw);

    state.contentBlockIndex++;
    state.toolCallsEmitted++;
}

function sendMessageStart(state: BufferedState, raw: any): void {
    const event = {
        type: 'message_start',
        message: {
            id: state.messageId,
            type: 'message',
            role: 'assistant',
            content: [],
            model: state.model,
            stop_reason: null,
            stop_sequence: null,
            usage: {
                input_tokens: state.inputTokens,
                output_tokens: state.outputTokens,
                cache_read_input_tokens: state.cachedInputTokens,
            },
        },
    };
    sendSSE(event, raw);
}

function finishStream(state: BufferedState, raw: any): void {
    // Determine stop reason
    const stopReason = state.toolCallsEmitted > 0
        ? 'tool_use'
        : state.finishReason === 'length'
            ? 'max_tokens'
            : 'end_turn';

    // Record token usage
    recordUsage({
        provider: state.provider,
        modelName: state.model,
        model: state.responseModel || undefined,
        inputTokens: state.inputTokens,
        outputTokens: state.outputTokens,
        cachedInputTokens: state.cachedInputTokens || undefined,
        streaming: true
    });

    // Send message_delta
    const deltaEvent = {
        type: 'message_delta',
        delta: {
            stop_reason: stopReason,
            stop_sequence: null,
        },
        usage: {
            output_tokens: state.outputTokens,
            cache_read_input_tokens: state.cachedInputTokens,
        },
    };
    sendSSE(deltaEvent, raw);

    // Send message_stop
    sendSSE({ type: 'message_stop' }, raw);

    raw.end();
}

function sendErrorEvent(error: Error, state: BufferedState, raw: any): void {
    // Record error to file
    recordError(error, {
        requestId: state.messageId,
        provider: state.provider,
        modelName: state.model,
        streaming: true
    });

    const event = {
        type: 'error',
        error: {
            type: 'api_error',
            message: error.message,
        },
    };
    sendSSE(event, raw);
    raw.end();
}

function sendSSE(data: any, raw: any): void {
    raw.write(`event: ${data.type}\n`);
    raw.write(`data: ${JSON.stringify(data)}\n\n`);
}
