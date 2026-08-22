// Configuration types for claude-adapter

export interface AdapterConfig {
  baseUrl: string;
  // May be empty ("") for gateways that serve anonymous/free-tier models and
  // reject placeholder credentials; no Authorization header is sent upstream.
  apiKey: string;
  models: ModelConfig;
  toolFormat?: 'native' | 'xml'; // Default: 'native'
  port?: number;
  // Generated locally and sent by Claude Code to authenticate to this proxy.
  // Optional here to support migration of configurations written before v2.2.1.
  proxyAuthToken?: string;
}

/** A configuration that is safe to use to start the proxy server. */
export interface ActiveAdapterConfig extends AdapterConfig {
  proxyAuthToken: string;
}

export interface ModelConfig {
  opus: string;
  sonnet: string;
  haiku: string;
}

export interface ClaudeSettings {
  env?: Record<string, string>;
  [key: string]: unknown; // Preserve other settings
}

export interface ClaudeJson {
  hasCompletedOnboarding?: boolean;
  [key: string]: unknown; // Preserve other settings
}
