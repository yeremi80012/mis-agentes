// ╔══════════════════════════════════════════════════════════════════════════════╗
//  test/smoke.test.js — Tests básicos sin dependencias externas (node:test).
//  Ejecutar:  npm test
//  Si ANTHROPIC_API_KEY está en .env, además hace un ping real (skipped si no).
// ╚══════════════════════════════════════════════════════════════════════════════╝

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
require('dotenv').config();

const { withRetry, isTransient } = require('../lib/retry');
const logger = require('../lib/logger');

// ── retry: clasificación de errores ──────────────────────────────────────────
test('isTransient detecta 429/5xx y códigos de red', () => {
  assert.equal(isTransient({ status: 429 }), true);
  assert.equal(isTransient({ status: 503 }), true);
  assert.equal(isTransient({ status: 401 }), false);
  assert.equal(isTransient({ status: 400 }), false);
  assert.equal(isTransient({ code: 'ECONNRESET' }), true);
  assert.equal(isTransient({ code: 'ENOTFOUND' }), true);
  assert.equal(isTransient(Object.assign(new Error('aborted'), { name: 'AbortError' })), true);
  assert.equal(isTransient(new Error('boom')), false);
});

// ── retry: reintenta transitorios y se rinde con permanentes ────────────────
test('withRetry reintenta hasta tener éxito', async () => {
  let n = 0;
  const out = await withRetry(async () => {
    n++;
    if (n < 3) { const e = new Error('temp'); e.status = 503; throw e; }
    return 'ok';
  }, { retries: 5, baseDelayMs: 1, maxDelayMs: 5 });
  assert.equal(out, 'ok');
  assert.equal(n, 3);
});

test('withRetry no reintenta errores permanentes (401)', async () => {
  let n = 0;
  await assert.rejects(
    withRetry(async () => { n++; const e = new Error('unauth'); e.status = 401; throw e; },
      { retries: 5, baseDelayMs: 1 }),
    /unauth/
  );
  assert.equal(n, 1);
});

test('withRetry agota intentos y lanza el último error', async () => {
  let n = 0;
  await assert.rejects(
    withRetry(async () => { n++; const e = new Error('still down'); e.status = 502; throw e; },
      { retries: 2, baseDelayMs: 1, maxDelayMs: 5 })
  );
  assert.equal(n, 3); // 1 inicial + 2 reintentos
});

// ── logger: redacta secretos ────────────────────────────────────────────────
test('logger.child existe y redact funciona en error()', () => {
  // Captura stdout/stderr para verificar redacción
  const writes = [];
  const origOut = process.stdout.write.bind(process.stdout);
  const origErr = process.stderr.write.bind(process.stderr);
  process.stdout.write = (c) => { writes.push(String(c)); return true; };
  process.stderr.write = (c) => { writes.push(String(c)); return true; };
  try {
    logger.info('test_event', { api_key: 'sk-ant-supersecret-xyz', other: 'visible' });
    logger.error('test_err',  { authorization: 'Bearer abcdef123456', detail: 42 });
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
  }
  const blob = writes.join('');
  assert.ok(!blob.includes('supersecret-xyz'), 'API key no debería aparecer en logs');
  assert.ok(!blob.includes('abcdef123456'), 'Bearer token no debería aparecer en logs');
  assert.ok(blob.includes('REDACTED'));
  assert.ok(blob.includes('visible'));
});

// ── Anthropic ping (solo si hay key) ────────────────────────────────────────
const apiKey = process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY;
test('Anthropic API responde con la key configurada', { skip: !apiKey && 'No hay ANTHROPIC_API_KEY en .env' }, async () => {
  const Anthropic = require('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey });
  const resp = await withRetry(
    () => client.messages.create({
      model: 'claude-3-haiku-20240307',
      max_tokens: 5,
      messages: [{ role: 'user', content: 'ping' }]
    }),
    { retries: 2, baseDelayMs: 200 }
  );
  assert.equal(resp.role, 'assistant');
  assert.ok(Array.isArray(resp.content));
});
