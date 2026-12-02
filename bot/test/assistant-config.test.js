import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadAssistantConfig } from '../src/assistant/config.js';
import { commands, commandsFor } from '../src/commands.js';

test('assistant config is off unless ASSISTANT=on', () => {
  for (const env of [{}, { ASSISTANT: 'off' }, { ASSISTANT: '1' }]) {
    assert.deepEqual(loadAssistantConfig(env), { enabled: false });
  }
});

test('assistant config defaults', () => {
  const c = loadAssistantConfig({ ASSISTANT: 'on' });
  assert.equal(c.enabled, true);
  assert.equal(c.stt.url, 'http://127.0.0.1:8790');
  assert.equal(c.stt.model, '');
  assert.equal(c.stt.language, '');
  assert.equal(c.llm.provider, 'claude-code');
  assert.equal(c.llm.fast, 'haiku');
  assert.equal(c.llm.deep, 'sonnet');
  assert.equal(c.llm.claudePath, 'claude');
});

test('assistant config: anthropic needs a key', () => {
  assert.throws(() => loadAssistantConfig({ ASSISTANT: 'on', ASSISTANT_LLM: 'anthropic' }), /ANTHROPIC_API_KEY/);
  const c = loadAssistantConfig({ ASSISTANT: 'on', ASSISTANT_LLM: 'anthropic', ANTHROPIC_API_KEY: 'k' });
  assert.equal(c.llm.provider, 'anthropic');
  assert.equal(c.llm.apiKey, 'k');
});

test('assistant config: unknown provider throws', () => {
  assert.throws(() => loadAssistantConfig({ ASSISTANT: 'on', ASSISTANT_LLM: 'gpt' }), /claude-code\|anthropic/);
});

test('assistant config: trailing slash stripped from STT url', () => {
  const c = loadAssistantConfig({ ASSISTANT: 'on', ASSISTANT_STT_URL: 'http://stt.local:9000//' });
  assert.equal(c.stt.url, 'http://stt.local:9000');
});

test('commandsFor adds /assistant only when on', () => {
  const off = commandsFor({});
  const on = commandsFor({ ASSISTANT: 'on' });
  assert.equal(off.length, commands.length);
  assert.equal(on.length, off.length + 1);
  assert.equal(on.at(-1).name, 'assistant');
  assert.deepEqual(on.at(-1).options.map((o) => o.name), ['optout', 'optin']);
});

test('assistant config: anthropic defaults to API model ids', () => {
  const c = loadAssistantConfig({ ASSISTANT: 'on', ASSISTANT_LLM: 'anthropic', ANTHROPIC_API_KEY: 'k' });
  assert.equal(c.llm.fast, 'claude-haiku-5-5');
  assert.equal(c.llm.deep, 'claude-sonnet-5-5');
});

test('assistant config: anthropic maps CLI aliases to API model ids', () => {
  const base = { ASSISTANT: 'on', ASSISTANT_LLM: 'anthropic', ANTHROPIC_API_KEY: 'k' };
  const c = loadAssistantConfig({ ...base, ASSISTANT_MODEL_FAST: 'sonnet', ASSISTANT_MODEL_DEEP: 'opus' });
  assert.equal(c.llm.fast, 'claude-sonnet-5-5');
  assert.equal(c.llm.deep, 'claude-opus-5-5');
  assert.equal(loadAssistantConfig({ ...base, ASSISTANT_MODEL_FAST: 'haiku' }).llm.fast, 'claude-haiku-5-5');
  assert.equal(loadAssistantConfig({ ...base, ASSISTANT_MODEL_FAST: 'claude-x-1' }).llm.fast, 'claude-x-1');
});

test('assistant config: claude-code keeps aliases', () => {
  const c = loadAssistantConfig({ ASSISTANT: 'on', ASSISTANT_MODEL_FAST: 'opus' });
  assert.equal(c.llm.fast, 'opus');
  assert.equal(c.llm.deep, 'sonnet');
});

test('assistant config: malformed STT url throws', () => {
  assert.throws(() => loadAssistantConfig({ ASSISTANT: 'on', ASSISTANT_STT_URL: 'not a url' }), /ASSISTANT_STT_URL/);
});
