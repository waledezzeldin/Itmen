import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAIProvider } from '../server/ai/index.ts';
import { callWithRetry, safeParseJson, withTimeout } from '../server/ai/util.ts';

describe('server/ai/index createAIProvider', () => {
  it('strips accidental surrounding quotes from env vars', () => {
    const provider = createAIProvider({
      AI_PROVIDER: '"gemini"',
      AI_MODEL: '""',
      AI_PAID_TIER: '"true"',
      GEMINI_API_KEY: '"test-key"',
      NODE_ENV: '"development"',
    });
    assert.equal(provider.name, 'gemini');
    assert.equal(provider.modelId, 'gemini-4-hydrogen');
    assert.equal(provider.available, true);
  });

  it('blocks AI calls in production when AI_PAID_TIER is not true', () => {
    const provider = createAIProvider({
      AI_PROVIDER: 'gemini',
      AI_PAID_TIER: 'false',
      GEMINI_API_KEY: 'test-key',
      NODE_ENV: 'production',
    });
    assert.equal(provider.available, false);
    assert.ok(provider.unavailableReason?.includes('AI_PAID_TIER=true'));
  });

  it('marks provider unavailable when API key is missing', () => {
    const provider = createAIProvider({ AI_PROVIDER: 'gemini', GEMINI_API_KEY: '' });
    assert.equal(provider.available, false);
  });

  it('throws on unsupported AI_PROVIDER', () => {
    assert.throws(
      () => createAIProvider({ AI_PROVIDER: 'unknown_vendor' }),
      /Unknown AI_PROVIDER/
    );
  });
});

describe('server/ai/util helpers', () => {
  it('parses plain JSON and markdown-fenced JSON safely', () => {
    assert.deepEqual(safeParseJson<{ ok: boolean }>('{"ok":true}'), { ok: true });
    assert.deepEqual(
      safeParseJson<{ ok: boolean }>('```json\n{"ok":true}\n```'),
      { ok: true }
    );
    assert.deepEqual(safeParseJson(undefined), {});
  });

  it('rejects promises that exceed timeout', async () => {
    await assert.rejects(
      () => withTimeout(new Promise((r) => setTimeout(r, 200)), 25),
      /LLM_TIMEOUT/
    );
  });

  it('retries transient errors once and stops immediately on fatal errors', async () => {
    let transientAttempts = 0;
    const result = await callWithRetry(
      async () => {
        transientAttempts += 1;
        if (transientAttempts === 1) throw new Error('temporary network error');
        return 'ok';
      },
      200,
      (msg) => msg.includes('API_KEY_INVALID'),
      2
    );
    assert.equal(result, 'ok');
    assert.equal(transientAttempts, 2);

    let fatalAttempts = 0;
    await assert.rejects(
      () =>
        callWithRetry(
          async () => {
            fatalAttempts += 1;
            throw new Error('API_KEY_INVALID');
          },
          200,
          (msg) => msg.includes('API_KEY_INVALID'),
          2
        ),
      /API_KEY_INVALID/
    );
    assert.equal(fatalAttempts, 1);
  });
});
