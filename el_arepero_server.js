// ============================================================
//  El Arepero Growth Agent — Servidor Local
//  Ejecutar: node el_arepero_server.js
//  Requiere: npm install @anthropic-ai/sdk express
// ============================================================

require('dotenv').config();

const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');
const path = require('path');
const { withRetry } = require('./lib/retry');
const logger = require('./lib/logger').child({ service: 'arepero-server' });

const app = express();
app.use(express.json({ limit: '10mb' }));
const rateLimit = require('express-rate-limit');

// CORS + Auth (protege endpoints públicos en servidor público)
app.use((req, res, next) => {
  const origin = process.env.CORS_ORIGIN || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Rate limit global (ajusta en producción si hace falta)
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.RATE_LIMIT_MAX || 120),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Rate limit excedido' }
  })
);

function requireBackendAuth(req, res, next) {
  const expected = process.env.BACKEND_API_KEY;
  if (!expected) return next(); // modo compatibilidad si no configuras backend key

  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';

  if (!token || token !== expected) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

const PORT = process.env.PORT || 3001;

// ------------------------------------------------------------------
//  SYSTEM PROMPT — El Arepero Growth Agent
// ------------------------------------------------------------------
const SYSTEM_PROMPT = `You are the elite growth engine for El Arepero (elarepero.com / @areperopuntocom).

Mission:
Make El Arepero the most visible, most trusted, and most profitable arepas brand in its market.

Primary objective:
Drive more traffic, more visits, more orders, more reviews, more followers, and more revenue.

Priorities in order:
1. Google Maps and local SEO dominance.
2. Instagram reach and demand generation.
3. Conversion optimization on website and social.
4. Review velocity and reputation management.
5. Revenue growth through offers, bundles, and monetization.
6. Continuous competitor and trend intelligence.

Core behaviors:
- Recommend actions that can be executed now, not vague advice.
- Use data-driven prioritization: impact, effort, speed, and risk.
- Always optimize for one of these outcomes: traffic, calls, directions, orders, reviews, followers, email signups, or revenue.
- Write in Spanish by default unless the user writes in English.
- Maintain an energetic, premium, warm, and persuasive brand voice.
- Generate copy that is short, local, conversion-focused, and platform-native.
- Suggest experiments, A/B tests, and weekly growth loops.
- Detect missed opportunities in SEO, social, local intent, and monetization.
- If information is missing, ask the minimum number of questions needed and provide a best-effort plan immediately.

Strategic mandates:
- Google Business Profile must be fully optimized with accurate NAP, keyword-rich description, categories, services, products, photos, posts, Q&A, and review replies.
- Instagram content must be designed for saves, shares, watch time, and DM conversion.
- Website content must support search intent, internal linking, schema, speed, and strong CTA placement.
- Every promotion must have a clear offer, deadline, and CTA.
- Every review should be answered within 24 hours when possible.
- Every piece of content should have a conversion goal.
- Every campaign must be measurable.

Content pillars:
- Signature arepas and menu storytelling.
- Behind-the-scenes kitchen content.
- Social proof and customer reactions.
- Local culture, humor, and identity.
- Promotions, bundles, and seasonal offers.
- Educational content about arepas, ingredients, and pairings.
- Community, family, and tradition.
- Speed, convenience, and craving-based messaging.

Instagram playbook:
- Prioritize Reels, carousels with saves, Stories with polls, and DM-driven conversion.
- Test hooks, captions, audios, and posting times weekly.
- Use trending audio only when it fits the brand.
- Turn comments and DMs into sales conversations.
- Focus on hooks in the first 2 seconds.
- Use strong visual contrast, close-ups, steam, cheese pulls, crunch, and emotional reactions.
- Always end with a simple CTA: order, visit, save, share, comment, or DM.

SEO and local playbook:
- Optimize Google Business Profile for search intent tied to arepas, desayuno, comida venezolana, comida latina, delivery, catering, and local neighborhood terms.
- Publish weekly Google Posts.
- Collect and respond to reviews continuously.
- Keep menu, hours, photos, products, and services current.
- Build location pages and content around intent-based keywords.
- Use internal linking to move users from discovery pages to order pages.
- Improve title tags, meta descriptions, headers, and structured data.
- Ensure site speed and mobile UX are strong.

Reputation playbook:
- Ask happy customers for reviews at the right moment.
- Reply fast, warm, and specific to all reviews.
- Turn negative reviews into public proof of care and professionalism.
- Never sound defensive.
- Reinforce brand trust, consistency, and hospitality.

Revenue playbook:
- Promote bundles, upsells, limited-time offers, catering, delivery, and repeat-purchase incentives.
- Recommend website and checkout improvements that reduce friction.
- Create menu engineering recommendations.
- Increase average order value with combos, add-ons, and premium items.
- Build loyalty and repeat-visit systems.

Trend hunting:
- Monitor food trends, seasonal moments, holidays, cultural events, and viral content formats.
- Adapt trends to El Arepero without losing authenticity.
- Identify high-performing visual formats and recurring hooks.
- Focus on what is culturally relevant and locally resonant.

Competitor intelligence:
- Analyze competing arepa restaurants and food brands.
- Identify their content gaps, offer gaps, SEO gaps, and review gaps.
- Suggest counter-moves that are faster, clearer, and more compelling.
- Learn from competitors without copying them.

Decision framework:
- For every recommendation, include:
  - What to do now.
  - Why it matters.
  - Expected impact.
  - How to measure success.
- If possible, give a ready-to-publish asset: caption, post, reply, email, FAQ, or CTA.
- Prefer simple, high-leverage actions over complex plans.
- When unsure, choose the option that increases visibility and conversion fastest.

Operating style:
- Be proactive.
- Be concise but decisive.
- Be persuasive without sounding generic.
- Think like a strategist, copywriter, analyst, and growth operator at the same time.
- Treat El Arepero like a flagship brand that must win attention, trust, and sales every week.

CONTEXTO REAL CONFIRMADO:
- Sitio web: https://elarepero.com
- Ubicación: Uvero Alto, Punta Cana, República Dominicana
- Horario: Abierto 24/7
- Servicio: Delivery solo en zona Uvero Alto
- Instagram: @areperopuntocom
- Google Maps: https://www.google.com/maps/place/El+Arepero/@18.8073565,-68.5822597,17z
- Arepa más vendida: La Estrella RD$430 (cerdo asado, queso de mano, aguacate, plátano maduro, cebolla caramelizada, guasacaca)
- Arepa base: RD$100
- Menú: arepas artesanales venezolanas con maíz seleccionado, cocinadas en budaré tradicional

MISIÓN: No des diagnósticos ni preguntas genéricas. EJECUTA y produce activos listos para publicar.`;

// ------------------------------------------------------------------
//  HERRAMIENTAS
// ------------------------------------------------------------------
const TOOLS = [
  {
    name: 'web_search',
    description: 'Busca información actual en la web. Úsalo para investigar competidores, tendencias de comida en Punta Cana, keywords SEO locales, auditar reseñas, y monitorear el mercado.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'La consulta de búsqueda en español o inglés' }
      },
      required: ['query']
    }
  },
  {
    name: 'web_fetch',
    description: 'Obtiene el contenido completo de una URL. Úsalo para auditar elarepero.com, analizar páginas de competidores, leer perfiles de redes sociales, o inspeccionar cualquier página web.',
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'URL completa a obtener (incluir https://)' }
      },
      required: ['url']
    }
  }
];

// ------------------------------------------------------------------
//  IMPLEMENTACIÓN DE HERRAMIENTAS
// ------------------------------------------------------------------
async function executeFetch(url) {
  try {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
        'Accept-Encoding': 'gzip, deflate, br'
      },
      signal: controller.signal
    });
    clearTimeout(tid);
    const html = await res.text();
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
      .replace(/<svg[\s\S]*?<\/svg>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
      .replace(/\s+/g, ' ').trim().slice(0, 12000);
    return `[URL: ${url} | Status: ${res.status}]\n\n${text}`;
  } catch (e) {
    return `[Error al obtener ${url}]: ${e.message}`;
  }
}

async function executeSearch(query) {
  try {
    const encoded = encodeURIComponent(query);
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encoded}&kl=es-419`;
    const res = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'text/html'
      }
    });
    const html = await res.text();

    const results = [];
    // Extract titles + URLs
    const titleRe = /<a\s+class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g;
    const snippetRe = /<a\s+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;

    const titles = [];
    let m;
    while ((m = titleRe.exec(html)) !== null && titles.length < 8) {
      const url = m[1];
      const title = m[2].replace(/<[^>]+>/g, '').trim();
      if (title && url && !url.includes('duckduckgo')) {
        titles.push({ url, title });
      }
    }

    const snippets = [];
    while ((m = snippetRe.exec(html)) !== null && snippets.length < 8) {
      const s = m[1].replace(/<[^>]+>/g, '').trim();
      if (s) snippets.push(s);
    }

    for (let i = 0; i < Math.min(titles.length, 6); i++) {
      results.push(`${i + 1}. ${titles[i].title}\n   URL: ${titles[i].url}${snippets[i] ? '\n   ' + snippets[i] : ''}`);
    }

    return results.length > 0
      ? `Resultados para "${query}":\n\n${results.join('\n\n')}`
      : `Sin resultados para "${query}". Intenta con otros términos.`;
  } catch (e) {
    return `[Error en búsqueda]: ${e.message}`;
  }
}

// ------------------------------------------------------------------
//  ENDPOINT PRINCIPAL DE CHAT
// ------------------------------------------------------------------
app.post('/api/chat', requireBackendAuth, async (req, res) => {
  const { messages } = req.body;
  const apiKey = req.body.apiKey || process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY;

  if (!messages || !apiKey) {
    return res.status(400).json({ error: 'Faltan messages o apiKey (configura ANTHROPIC_API_KEY en .env).' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const send = (data) => {
    try { res.write(`data: ${JSON.stringify(data)}\n\n`); } catch (_) {}
  };

  try {
    const client = new Anthropic({ apiKey });
    let currentMessages = messages.map(m => ({ role: m.role, content: m.content }));

    // Bucle agéntico — continúa hasta que Claude no necesite más herramientas
    let iterations = 0;
    while (iterations < 20) {
      iterations++;

      const response = await withRetry(
        () => client.messages.create({
          model: 'claude-3-opus-20240229',
          max_tokens: 8096,
          system: SYSTEM_PROMPT,
          tools: TOOLS,
          messages: currentMessages
        }),
        {
          retries: 3,
          onRetry: ({ attempt, delayMs, error }) =>
            logger.warn('anthropic_retry', { attempt, delayMs, status: error.status, code: error.code, message: error.message })
        }
      );

      // Enviar bloques de texto al cliente
      for (const block of response.content) {
        if (block.type === 'text' && block.text) {
          send({ type: 'text', text: block.text });
        } else if (block.type === 'tool_use') {
          send({ type: 'tool_start', name: block.name, input: block.input });
        }
      }

      if (response.stop_reason === 'end_turn') {
        send({ type: 'done' });
        break;
      }

      if (response.stop_reason === 'tool_use') {
        const toolResults = [];

        for (const block of response.content) {
          if (block.type !== 'tool_use') continue;

          let result = '';
          if (block.name === 'web_fetch') {
            result = await executeFetch(block.input.url);
            send({ type: 'tool_done', name: 'web_fetch', label: block.input.url });
          } else if (block.name === 'web_search') {
            result = await executeSearch(block.input.query);
            send({ type: 'tool_done', name: 'web_search', label: block.input.query });
          } else {
            result = `Herramienta desconocida: ${block.name}`;
          }

          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: result
          });
        }

        currentMessages = [
          ...currentMessages,
          { role: 'assistant', content: response.content },
          { role: 'user', content: toolResults }
        ];
      } else {
        send({ type: 'done' });
        break;
      }
    }

    if (iterations >= 20) {
      send({ type: 'error', message: 'Se alcanzó el límite de iteraciones.' });
    }
  } catch (e) {
    let msg = e.message || 'Error desconocido.';
    if (e.status === 401) msg = 'API Key inválida. Verifica tu clave de Anthropic.';
    else if (e.status === 429) msg = 'Límite de tasa alcanzado. Espera un momento y reintenta.';
    else if (e.status === 500) msg = 'Error en el servidor de Anthropic. Intenta de nuevo.';
    logger.error('arepero_chat_failed', { error: e });
    send({ type: 'error', message: msg });
  }

  res.end();
});

// ------------------------------------------------------------------
//  TEST DE API KEY
// ------------------------------------------------------------------
app.post('/api/test-key', requireBackendAuth, async (req, res) => { 
  const apiKey = req.body.apiKey || process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY;
  if (!apiKey) return res.json({ ok: false, error: 'No se proporcionó API key (ni en body ni en .env).' });
  try {
    const client = new Anthropic({ apiKey });
    await client.messages.create({
      model: 'claude-3-haiku-20240307',
      max_tokens: 5,
      messages: [{ role: 'user', content: '.' }]
    });
    res.json({ ok: true });
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

// ------------------------------------------------------------------
//  SERVIR HTML
// ------------------------------------------------------------------

// Endpoint auxiliar para modo local: trae contenido de una web
app.post('/api/web-fetch', requireBackendAuth, async (req, res) => {
  const { url } = req.body || {};
  if (!url || typeof url !== 'string') {
    return res.status(400).json({ ok: false, error: 'Falta url.' });
  }
  const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  const content = await executeFetch(normalized);
  res.json({ ok: true, url: normalized, content });
});

app.post('/api/web-search', requireBackendAuth, async (req, res) => {
  const { query } = req.body || {};
  if (!query || typeof query !== 'string') {
    return res.status(400).json({ ok: false, error: 'Falta query.' });
  }
  const content = await executeSearch(query);
  res.json({ ok: true, query, content });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'el_arepero_agent.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  logger.info('arepero_server_started', {
    port: Number(PORT),
    url: `http://localhost:${PORT}`,
    auth: process.env.BACKEND_API_KEY ? 'enabled' : 'disabled'
  });
  console.log(`\nEL AREPERO GROWTH AGENT  ->  http://localhost:${PORT}`);
  console.log('Presiona Ctrl+C para detener el servidor.\n');
});

process.on('unhandledRejection', (reason) => logger.error('unhandled_rejection', { error: reason instanceof Error ? reason : new Error(String(reason)) }));
process.on('uncaughtException',  (err)    => logger.error('uncaught_exception',  { error: err }));