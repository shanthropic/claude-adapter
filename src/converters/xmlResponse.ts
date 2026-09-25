import { AnthropicContentBlock, AnthropicMessageResponse } from '../types/anthropic';
import { OpenAIChatResponse } from '../types/openai';
import { generateToolUseId } from './tools';
import { UpstreamResponseError } from './response';

const THINK_BLOCK_PATTERN = /<think>[\s\S]*?<\/think>/gi;
const TOOL_CODE_PATTERN = /<tool_code\s+name\s*=\s*"([^"]+)"\s*>([\s\S]*?)<\/\s*tool_code\s*>/gi;

/** Convert an XML-mode text completion into Anthropic text and tool-use blocks. */
export function convertXmlResponseToAnthropic(
  openaiResponse: OpenAIChatResponse,
  originalModelRequested: string
): AnthropicMessageResponse {
  const choice = openaiResponse.choices?.[0];
  if (!choice?.message) {
    throw new UpstreamResponseError('Upstream response did not include a completion choice');
  }

  const source = (choice.message.content ?? '').replace(THINK_BLOCK_PATTERN, '');
  const content: AnthropicContentBlock[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = TOOL_CODE_PATTERN.exec(source)) !== null) {
    const precedingText = source.slice(cursor, match.index).trim();
    if (precedingText) content.push({ type: 'text', text: precedingText });

    const rawInput = match[2].trim();
    let input: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawInput);
      input =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : { raw: rawInput };
    } catch {
      input = { raw: rawInput };
    }

    content.push({ type: 'tool_use', id: generateToolUseId(), name: match[1], input });
    cursor = match.index + match[0].length;
  }

  const trailingText = source.slice(cursor).trim();
  if (trailingText) content.push({ type: 'text', text: trailingText });

  const usage = openaiResponse.usage;
  const stopReason = content.some((block) => block.type === 'tool_use')
    ? 'tool_use'
    : choice.finish_reason === 'length'
      ? 'max_tokens'
      : choice.finish_reason === 'stop'
        ? 'end_turn'
        : choice.finish_reason === null
          ? null
          : 'end_turn';

  return {
    id: `msg_${openaiResponse.id}`,
    type: 'message',
    role: 'assistant',
    content,
    model: originalModelRequested,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: {
      input_tokens: usage?.prompt_tokens ?? 0,
      output_tokens: usage?.completion_tokens ?? 0,
      cache_read_input_tokens: usage?.prompt_tokens_details?.cached_tokens,
    },
  };
}
