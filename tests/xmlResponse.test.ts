import { convertXmlResponseToAnthropic } from '../src/converters/xmlResponse';

describe('convertXmlResponseToAnthropic', () => {
  const response = (content: string, finish_reason: 'stop' | 'length' | null = 'stop') => ({
    id: 'completion-1',
    object: 'chat.completion' as const,
    created: 0,
    model: 'provider-model',
    choices: [{ index: 0, finish_reason, message: { role: 'assistant' as const, content } }],
  });

  it('converts XML tool calls and keeps surrounding text', () => {
    const result = convertXmlResponseToAnthropic(
      response('Before. <tool_code name="read">{"path":"a"}</tool_code> After.'),
      'requested-model'
    );

    expect(result.content.map((block) => block.type)).toEqual(['text', 'tool_use', 'text']);
    expect(result.content[1]).toMatchObject({
      type: 'tool_use',
      name: 'read',
      input: { path: 'a' },
    });
    expect(result.stop_reason).toBe('tool_use');
  });

  it('removes thinking blocks and maps length to max_tokens', () => {
    const result = convertXmlResponseToAnthropic(
      response('<think>private reasoning</think>Visible answer', 'length'),
      'requested-model'
    );

    expect(result.content).toEqual([{ type: 'text', text: 'Visible answer' }]);
    expect(result.stop_reason).toBe('max_tokens');
  });
});
