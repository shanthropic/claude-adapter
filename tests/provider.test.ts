// Tests for upstream provider utilities: tier model resolution and
// keyless/anonymous client construction.
import { createUpstreamClient, resolveUpstreamModel } from '../src/utils/provider';
import type { ActiveAdapterConfig } from '../src/types/config';

const baseConfig = (overrides: Partial<ActiveAdapterConfig> = {}): ActiveAdapterConfig => ({
    baseUrl: 'https://upstream.test/v1',
    apiKey: 'sk-upstream-test',
    models: { opus: 'up-opus', sonnet: 'up-sonnet', haiku: 'up-haiku' },
    proxyAuthToken: 'proxy-token',
    ...overrides,
});

const completionPayload = {
    id: 'chatcmpl-1',
    object: 'chat.completion',
    created: 1700000000,
    model: 'up-sonnet',
    choices: [
        {
            index: 0,
            message: { role: 'assistant', content: 'ok' },
            finish_reason: 'stop',
        },
    ],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
};

describe('resolveUpstreamModel', () => {
    const models = baseConfig().models;

    it('passes exact configured names through unchanged', () => {
        expect(resolveUpstreamModel('up-opus', models)).toBe('up-opus');
        expect(resolveUpstreamModel('up-sonnet', models)).toBe('up-sonnet');
        expect(resolveUpstreamModel('up-haiku', models)).toBe('up-haiku');
    });

    it('maps opus ids to the opus tier', () => {
        expect(resolveUpstreamModel('claude-opus-4-8', models)).toBe('up-opus');
        expect(resolveUpstreamModel('claude-ultra-1', models)).toBe('up-opus');
    });

    it('maps haiku ids used by background tasks to the haiku tier', () => {
        expect(resolveUpstreamModel('claude-3-5-haiku-20241022', models)).toBe('up-haiku');
    });

    it('maps small-model variants to the haiku tier', () => {
        expect(resolveUpstreamModel('gpt-5-mini', models)).toBe('up-haiku');
        expect(resolveUpstreamModel('some-model-nano', models)).toBe('up-haiku');
    });

    it('maps dated sonnet ids to the sonnet tier', () => {
        expect(resolveUpstreamModel('claude-sonnet-4-5-20250929', models)).toBe('up-sonnet');
    });

    it('defaults unknown names to the sonnet tier so raw ids never leak upstream', () => {
        expect(resolveUpstreamModel('some-future-model', models)).toBe('up-sonnet');
        expect(resolveUpstreamModel('', models)).toBe('up-sonnet');
    });
});

describe('createUpstreamClient authorization header', () => {
    const originalFetch = globalThis.fetch;

    afterEach(() => {
        globalThis.fetch = originalFetch;
        jest.restoreAllMocks();
    });

    function stubFetch(): jest.Mock {
        const fetchMock = jest.fn(async () => ({
            ok: true,
            status: 200,
            statusText: 'OK',
            headers: new Headers({ 'content-type': 'application/json' }),
            json: async () => completionPayload,
            text: async () => JSON.stringify(completionPayload),
        }));
        globalThis.fetch = fetchMock as unknown as typeof fetch;
        return fetchMock;
    }

    async function sendOneMessage(client: ReturnType<typeof createUpstreamClient>): Promise<void> {
        await client.chat.completions.create({
            model: 'whatever-tier-name',
            max_tokens: 8,
            messages: [{ role: 'user', content: 'hi' }],
        });
    }

    it('sends a Bearer Authorization header when an API key is configured', async () => {
        const fetchMock = stubFetch();
        const client = createUpstreamClient(baseConfig());

        await sendOneMessage(client);

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const init = fetchMock.mock.calls[0][1] as { headers?: string[][] | Record<string, string> };
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer sk-upstream-test');
    });

    it('strips the Authorization header entirely for keyless upstreams', async () => {
        const fetchMock = stubFetch();
        const client = createUpstreamClient(baseConfig({ apiKey: '' }));

        await sendOneMessage(client);

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const init = fetchMock.mock.calls[0][1] as { headers?: string[][] | Record<string, string> };
        expect(new Headers(init.headers).get('authorization')).toBeNull();
    });

    it('treats whitespace-only API keys as keyless', () => {
        expect(hasKey(baseConfig({ apiKey: '' }))).toBe(false);
        expect(hasKey(baseConfig({ apiKey: '   ' }))).toBe(false);
        expect(hasKey(baseConfig())).toBe(true);
    });

    function hasKey(config: ActiveAdapterConfig): boolean {
        // Re-exported helper keeps this behavior covered without leaking
        // implementation details into other suites.
        return require('../src/utils/provider').hasUpstreamApiKey(config);
    }
});
