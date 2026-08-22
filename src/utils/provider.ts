import OpenAI, { type ClientOptions } from 'openai';
import type { ActiveAdapterConfig } from '../types/config';

export function isAzureOpenAIEndpoint(baseUrl: string): boolean {
    try {
        const url = new URL(baseUrl);
        const hostname = url.hostname.toLowerCase();

        return hostname.endsWith('.openai.azure.com') || hostname.includes('.services.ai.azure.com');
    } catch {
        return false;
    }
}

/**
 * Resolve the upstream model for an incoming Anthropic model name.
 *
 * Claude Code does not always send one of the three tier aliases: background
 * tasks and subagents emit concrete ids such as "claude-3-5-haiku-20241022"
 * or "claude-opus-4-8". Passing those through verbatim leaks raw Claude model
 * names to OpenAI-compatible providers, where they can fail authentication or
 * be billed on a different tier than the configured mappings intend.
 */
export function resolveUpstreamModel(
    anthropicModel: string,
    models: ActiveAdapterConfig['models']
): string {
    const requested = typeof anthropicModel === 'string' ? anthropicModel : '';
    if (!models) {
        return requested;
    }

    // Exact configured names pass through untouched.
    if (requested === models.opus || requested === models.sonnet || requested === models.haiku) {
        return requested;
    }

    if (/opus|ultra/i.test(requested)) {
        return models.opus;
    }
    if (/haiku|small|mini|nano|flash|fast/i.test(requested)) {
        return models.haiku;
    }
    if (/sonnet/i.test(requested)) {
        return models.sonnet;
    }

    // Unknown ids default to the balanced tier so unrecognised names never
    // reach the upstream provider verbatim.
    return models.sonnet;
}

type UpstreamFetch = NonNullable<ClientOptions['fetch']>;

function collectHeaderPairs(incoming: unknown): Record<string, string> {
    const headers: Record<string, string> = {};
    if (incoming && typeof (incoming as Headers).forEach === 'function') {
        (incoming as Headers).forEach((value, key) => {
            headers[key] = value;
        });
    } else if (Array.isArray(incoming)) {
        for (const pair of incoming as Array<[string, string]>) {
            headers[pair[0]] = pair[1];
        }
    } else if (incoming && typeof incoming === 'object') {
        Object.assign(headers, incoming);
    }
    return headers;
}

/** True when the configuration carries a usable upstream API key. */
export function hasUpstreamApiKey(config: ActiveAdapterConfig): boolean {
    return typeof config.apiKey === 'string' && config.apiKey.trim().length > 0;
}

/**
 * Build the upstream OpenAI-compatible client.
 *
 * When `config.apiKey` is empty (or whitespace), the client operates in
 * keyless mode: the SDK receives a placeholder key to satisfy its
 * constructor, but every outgoing request strips the Authorization header.
 * This enables gateways that serve anonymous/free-tier models and reject
 * dummy credentials with 401.
 */
export function createUpstreamClient(config: ActiveAdapterConfig): OpenAI {
    const keyed = hasUpstreamApiKey(config);

    const options: ClientOptions = {
        baseURL: config.baseUrl,
        apiKey: keyed ? (config.apiKey as string) : 'keyless',
    };

    // Always route through a wrapper so keyless mode can strip the
    // Authorization header; keyed mode passes it through untouched.
    const upstreamFetch: UpstreamFetch = async (url, init) => {
        const headers = collectHeaderPairs(init?.headers);
        if (!keyed) {
            delete headers['authorization'];
        }
        if (init) {
            (init as { headers?: unknown }).headers = new Headers(headers);
        }
        return globalThis.fetch(url, { ...init, headers: new Headers(headers) });
    };
    options.fetch = upstreamFetch;

    return new OpenAI(options);
}
