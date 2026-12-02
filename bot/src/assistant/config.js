const PROVIDERS = ['claude-code', 'anthropic'];

// Claude Code takes short aliases; the Anthropic Messages API needs full model ids.
const DEFAULT_MODELS = {
  'claude-code': { fast: 'haiku', deep: 'sonnet' },
  anthropic: { fast: 'claude-haiku-5-5', deep: 'claude-sonnet-5-5' },
};
const API_ALIASES = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' };

function model(provider, value, kind) {
  const m = String(value || '').trim() || DEFAULT_MODELS[provider][kind];
  return provider === 'anthropic' ? API_ALIASES[m.toLowerCase()] ?? m : m;
}

/**
 * Read the live GM assistant config from env. Everything is off unless ASSISTANT=on.
 * Throws on an unknown ASSISTANT_LLM, anthropic without a key, or a malformed ASSISTANT_STT_URL.
 */
export function loadAssistantConfig(env = process.env) {
  if (env.ASSISTANT !== 'on') return { enabled: false };
  const provider = (env.ASSISTANT_LLM || 'claude-code').trim();
  if (!PROVIDERS.includes(provider)) {
    throw new Error(`ASSISTANT_LLM must be ${PROVIDERS.join('|')}, got "${provider}"`);
  }
  const apiKey = (env.ANTHROPIC_API_KEY || '').trim();
  if (provider === 'anthropic' && !apiKey) throw new Error('ASSISTANT_LLM=anthropic needs ANTHROPIC_API_KEY');
  const sttUrl = (env.ASSISTANT_STT_URL || 'http://127.0.0.1:8790').trim().replace(/\/+$/, '');
  try {
    new URL(sttUrl);
  } catch {
    throw new Error('ASSISTANT_STT_URL is not a valid URL');
  }
  return {
    enabled: true,
    stt: {
      url: sttUrl,
      key: env.ASSISTANT_STT_KEY || '',
      model: env.ASSISTANT_STT_MODEL || '',
      language: env.ASSISTANT_STT_LANGUAGE || '',
    },
    llm: {
      provider,
      apiKey,
      fast: model(provider, env.ASSISTANT_MODEL_FAST, 'fast'),
      deep: model(provider, env.ASSISTANT_MODEL_DEEP, 'deep'),
      claudePath: env.CLAUDE_PATH || 'claude',
    },
  };
}
