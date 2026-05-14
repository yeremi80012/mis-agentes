// ╔══════════════════════════════════════════════════════════════════════════════╗
//  lib/retry.js — Retry con backoff exponencial + jitter
//  Reintenta solo errores transitorios: 408, 425, 429, 500, 502, 503, 504 y fallos
//  de red (ECONNRESET, ETIMEDOUT, ENOTFOUND, EAI_AGAIN, AbortError).
//  No reintenta 400/401/403/404 (errores del cliente: no se arreglan reintentando).
// ╚══════════════════════════════════════════════════════════════════════════════╝

'use strict';

const TRANSIENT_HTTP = new Set([408, 425, 429, 500, 502, 503, 504]);
const TRANSIENT_CODES = new Set([
  'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN',
  'ECONNREFUSED', 'EPIPE', 'UND_ERR_SOCKET'
]);

function isTransient(err) {
  if (!err) return false;
  if (err.name === 'AbortError') return true;
  if (typeof err.status === 'number' && TRANSIENT_HTTP.has(err.status)) return true;
  if (err.code && TRANSIENT_CODES.has(err.code)) return true;
  // Anthropic SDK envuelve algunos errores con `status`; fetch nativo expone `cause.code`
  if (err.cause && err.cause.code && TRANSIENT_CODES.has(err.cause.code)) return true;
  return false;
}

/**
 * Ejecuta `fn` con reintentos. Lanza el último error si se agotan los intentos.
 * @param {() => Promise<any>} fn
 * @param {object} [opts]
 * @param {number} [opts.retries=3]      Reintentos adicionales (4 intentos en total)
 * @param {number} [opts.baseDelayMs=500]  Delay base; crece 2^n
 * @param {number} [opts.maxDelayMs=8000]  Tope del delay
 * @param {(err: Error) => boolean} [opts.shouldRetry]  Override del filtro
 * @param {(info: {attempt: number, delayMs: number, error: Error}) => void} [opts.onRetry]
 */
async function withRetry(fn, opts = {}) {
  const retries = opts.retries ?? 3;
  const baseDelayMs = opts.baseDelayMs ?? 500;
  const maxDelayMs = opts.maxDelayMs ?? 8000;
  const shouldRetry = opts.shouldRetry ?? isTransient;
  const onRetry = opts.onRetry;

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === retries || !shouldRetry(err)) throw err;

      // Respeta Retry-After si el servidor lo manda (segundos o ms)
      const retryAfter = err.headers?.['retry-after'] || err.response?.headers?.['retry-after'];
      let delayMs;
      if (retryAfter) {
        const n = Number(retryAfter);
        delayMs = Number.isFinite(n) ? n * 1000 : baseDelayMs * 2 ** attempt;
      } else {
        delayMs = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      }
      // Jitter completo: evita "thundering herd" entre clientes concurrentes
      delayMs = Math.floor(Math.random() * delayMs);

      if (onRetry) onRetry({ attempt: attempt + 1, delayMs, error: err });
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

module.exports = { withRetry, isTransient };
