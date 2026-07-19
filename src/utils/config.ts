// Configuration file management utilities
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { randomBytes } from 'crypto';
import { ActiveAdapterConfig, AdapterConfig, ClaudeJson, ClaudeSettings } from '../types/config';
import { ensureDirExists, hardenPrivateFile, writePrivateJsonFile } from './fileStorage';

const CONFIG_DIR = path.join(os.homedir(), '.claude-adapter');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

/**
 * Load configuration from ~/.claude-adapter/config.json
 */
export function loadConfig(): AdapterConfig | null {
  try {
    if (!fs.existsSync(CONFIG_FILE)) {
      return null;
    }
    ensureDirExists(CONFIG_DIR);
    hardenPrivateFile(CONFIG_FILE);
    const content = fs.readFileSync(CONFIG_FILE, 'utf-8');
    return JSON.parse(content) as AdapterConfig;
  } catch {
    return null;
  }
}

/**
 * Save configuration to ~/.claude-adapter/config.json
 */
export function saveConfig(config: AdapterConfig): void {
  ensureDirExists(CONFIG_DIR);
  writePrivateJsonFile(CONFIG_FILE, config);
}

/**
 * Add the proxy credential required by current versions to a legacy config.
 * The value is generated once and then preserved through reconfiguration.
 */
export function ensureProxyAuthToken(config: AdapterConfig): ActiveAdapterConfig {
  if (typeof config.proxyAuthToken === 'string' && config.proxyAuthToken.trim().length > 0) {
    return config as ActiveAdapterConfig;
  }

  const migratedConfig: ActiveAdapterConfig = {
    ...config,
    proxyAuthToken: randomBytes(32).toString('base64url'),
  };
  saveConfig(migratedConfig);
  return migratedConfig;
}

/** Preserve the existing proxy token when the provider configuration changes. */
export function preserveProxyAuthToken(
  nextConfig: AdapterConfig,
  previousConfig: AdapterConfig | null
): AdapterConfig {
  return previousConfig?.proxyAuthToken
    ? { ...nextConfig, proxyAuthToken: previousConfig.proxyAuthToken }
    : nextConfig;
}

/**
 * Check if configuration exists
 */
export function configExists(): boolean {
  return fs.existsSync(CONFIG_FILE);
}

/**
 * Get the config directory path
 */
export function getConfigDir(): string {
  return CONFIG_DIR;
}

// Claude settings file paths
const CLAUDE_JSON_PATH = path.join(os.homedir(), '.claude.json');
const CLAUDE_SETTINGS_DIR = path.join(os.homedir(), '.claude');
const CLAUDE_SETTINGS_PATH = path.join(CLAUDE_SETTINGS_DIR, 'settings.json');

/**
 * Update ~/.claude.json to set hasCompletedOnboarding
 */
export function updateClaudeJson(): void {
  let claudeJson: ClaudeJson = {};

  try {
    if (fs.existsSync(CLAUDE_JSON_PATH)) {
      const content = fs.readFileSync(CLAUDE_JSON_PATH, 'utf-8');
      claudeJson = JSON.parse(content);
    }
  } catch {
    // Start fresh if file is corrupted
    claudeJson = {};
  }

  claudeJson.hasCompletedOnboarding = true;
  // Do not change permissions on the user's entire home directory.
  writePrivateJsonFile(CLAUDE_JSON_PATH, claudeJson, false);
}

/**
 * Update ~/.claude/settings.json with proxy environment variables
 */
export function updateClaudeSettings(
  proxyUrl: string,
  models: { opus: string; sonnet: string; haiku: string },
  proxyAuthToken: string
): void {
  ensureDirExists(CLAUDE_SETTINGS_DIR);

  let settings: ClaudeSettings = {};

  try {
    if (fs.existsSync(CLAUDE_SETTINGS_PATH)) {
      const content = fs.readFileSync(CLAUDE_SETTINGS_PATH, 'utf-8');
      settings = JSON.parse(content);
    }
  } catch {
    // Start fresh if file is corrupted
    settings = {};
  }

  // Merge env settings
  settings.env = {
    ...(settings.env || {}),
    ANTHROPIC_BASE_URL: proxyUrl,
    ANTHROPIC_AUTH_TOKEN: proxyAuthToken,
    ANTHROPIC_DEFAULT_OPUS_MODEL: models.opus,
    ANTHROPIC_DEFAULT_SONNET_MODEL: models.sonnet,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: models.haiku,
  };

  writePrivateJsonFile(CLAUDE_SETTINGS_PATH, settings);
}

/**
 * Get paths for display purposes
 */
export function getClaudePaths(): { claudeJson: string; claudeSettings: string } {
  return {
    claudeJson: CLAUDE_JSON_PATH,
    claudeSettings: CLAUDE_SETTINGS_PATH,
  };
}
