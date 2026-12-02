const PROVIDERS = ['claude-code', 'anthropic'];

/**
 * Read the live GM assistant config from env. Everything is off unless ASSISTANT=on.
 * Throws on an unknown ASSISTANT_LLM or anthropic without a key.
 */
export function loadAssistantConfig(env = process.env) {
  if (env.ASSISTANT !== 'on') return { enabled: false };
  const provider = (env.ASSISTANT_LLM || 'claude-code').trim();
  if (!PROVIDERS.includes(provider)) {
    throw new Error(`ASSISTANT_LLM must be ${PROVIDERS.join('|')}, got "${provider}"`);
  }
  const apiKey = (env.ANTHROPIC_API_KEY || '').trim();
  if (provider === 'anthropic' && !apiKey) throw new Error('ASSISTANT_LLM=anthropic needs ANTHROPIC_API_KEY');
  return {
    enabled: true,
    stt: {
      url: (env.ASSISTANT_STT_URL || 'http://127.0.0.1:8790').trim().replace(/\/+$/, ''),
      key: env.ASSISTANT_STT_KEY || '',
      model: env.ASSISTANT_STT_MODEL || '',
      language: env.ASSISTANT_STT_LANGUAGE || '',
    },
    llm: {
      provider,
      apiKey,
      fast: env.ASSISTANT_MODEL_FAST || 'haiku',
      deep: env.ASSISTANT_MODEL_DEEP || 'sonnet',
      claudePath: env.CLAUDE_PATH || 'claude',
    },
  };
}
