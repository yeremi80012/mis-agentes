// ╔══════════════════════════════════════════════════════════════════════════════╗
//  lib/logger.js — Logger JSON estructurado, cero dependencias
//  Niveles: debug < info < warn < error. Controla con LOG_LEVEL (default: info).
//  Redacta automáticamente campos sensibles (api_key, access_token, authorization).
// ╚══════════════════════════════════════════════════════════════════════════════╝

'use strict';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const CURRENT = LEVELS[(process.env.LOG_LEVEL || 'info').toLowerCase()] ?? LEVELS.info;
const SERVICE = process.env.SERVICE_NAME || 'agent-server';

const SENSITIVE_KEYS = /^(apikey|api_key|access_token|refresh_token|authorization|password|secret|backend_api_key|anthropic_api_key|claude_api_key)$/i;

function redact(value) {
  if (value == null) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(redact);
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEYS.test(k)) {
      out[k] = typeof v === 'string' && v.length > 8 ? `${v.slice(0, 4)}…[REDACTED]` : '[REDACTED]';
    } else if (v && typeof v === 'object') {
      out[k] = redact(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function emit(level, msg, meta) {
  if (LEVELS[level] < CURRENT) return;
  const entry = {
    ts: new Date().toISOString(),
    level,
    service: SERVICE,
    msg,
    ...(meta ? redact(meta) : {})
  };
  // stderr para warn/error, stdout para el resto — facilita pipes en producción
  const stream = level === 'error' || level === 'warn' ? process.stderr : process.stdout;
  stream.write(JSON.stringify(entry) + '\n');
}

const logger = {
  debug: (msg, meta) => emit('debug', msg, meta),
  info:  (msg, meta) => emit('info',  msg, meta),
  warn:  (msg, meta) => emit('warn',  msg, meta),
  error: (msg, meta) => {
    // Acepta Error directo o meta con .error
    if (meta instanceof Error) meta = { error: { name: meta.name, message: meta.message, status: meta.status, stack: meta.stack } };
    else if (meta?.error instanceof Error) {
      const e = meta.error;
      meta = { ...meta, error: { name: e.name, message: e.message, status: e.status, stack: e.stack } };
    }
    emit('error', msg, meta);
  },
  child: (bindings) => ({
    debug: (msg, meta) => logger.debug(msg, { ...bindings, ...meta }),
    info:  (msg, meta) => logger.info(msg,  { ...bindings, ...meta }),
    warn:  (msg, meta) => logger.warn(msg,  { ...bindings, ...meta }),
    error: (msg, meta) => logger.error(msg, { ...bindings, ...meta })
  })
};

module.exports = logger;
