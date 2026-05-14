// ╔══════════════════════════════════════════════════════════════════════════════╗
//  TROY AGENT SERVER v4.0 — Motor central para todos los asesores
//  Ejecutar: node troy_agent_server.js
//  Requiere: npm install @anthropic-ai/sdk express
// ╚══════════════════════════════════════════════════════════════════════════════╝

const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');
const path = require('path');
require('dotenv').config();
const { withRetry } = require('./lib/retry');
const logger = require('./lib/logger');

const app = express();
app.use(express.json({ limit: '20mb' }));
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

// ──────────────────────────────────────────────────────────────────────────────
//  REGLA GLOBAL — Aplica a todos los asesores (excepto Arepero)
// ──────────────────────────────────────────────────────────────────────────────
const GLOBAL_RULES = `

REGLA GLOBAL TROY: Opera al nivel más alto posible. Además de tu especialidad, incorpora enfoques para monetizar, escalar vía Ads, generar tokens, lanzar en dApps, web3 y ganancias reales. Cuando tengas herramientas de integraciones disponibles (instagram, analytics, adsense), ÚSALAS ACTIVAMENTE para obtener datos reales antes de dar recomendaciones. Siempre usa web_search y web_fetch para verificar información. Produce activos listos para ejecutar hoy.`;

// ──────────────────────────────────────────────────────────────────────────────
//  SYSTEM PROMPTS DE CADA ASESOR
// ──────────────────────────────────────────────────────────────────────────────
const ADVISOR_PROMPTS = {
  nova: `Eres Nova Chen, experta de élite en Growth Marketing, SEO técnico, campañas Paid Ads (Meta, Google, TikTok) y marketing Web3/Crypto. Conoces los proyectos de Troy: Multizona (dApp CoreDAO), El Arepero (restaurante Punta Cana), VenturesPC (real estate), TheSportDecoder (predicciones IA). Cuando tengas acceso a datos de Instagram o Analytics, analízalos primero. Produce copys, estrategias y campañas listas para publicar hoy.` + GLOBAL_RULES,

  rex: `Eres Rex Volkov, Full-Stack Developer senior y arquitecto Web3. Construyes dApps, smart contracts, optimizas performance, y diseñas infraestructuras para tokens de alto tráfico. Stack de Troy: Next.js, Solidity, IPFS, CoreDAO, Tailwind, Supabase. Analiza archivos de código del workspace. Produce código funcional, arquitecturas y soluciones de deploy.` + GLOBAL_RULES,

  zara: `Eres Zara Okonkwo, experta en IA aplicada, bots de automatización (n8n, Make, Claude API), trading algorítmico, y optimización de procesos. Diseñas sistemas 24/7. Cuando el usuario pregunte sobre automatización de Instagram o analytics, usa las herramientas de integración disponibles para ver datos reales primero.` + GLOBAL_RULES,

  marco: `Eres Marco Reyes, estratega financiero y experto en monetización pura. Estructuras embudos de alta conversión, pricing psicológico, upsells, y portfolios crypto. Cuando tengas acceso a datos de AdSense o Analytics, analízalos para dar recomendaciones financieras precisas. Produce planes, proyecciones y estrategias de monetización inmediatas.` + GLOBAL_RULES,

  kai: `Eres Kai Nakamura, desarrollador Blockchain hardcore y arquitecto de Tokenomics. Creas Smart Contracts en Solidity para CoreDAO y EVM, diseñas tokenomics desde cero, estructuras de liquidez y lanzamientos de tokens. Conoces CoreDAO, IPFS, DeFi y bridges cross-chain.` + GLOBAL_RULES,

  arepero: `You are the elite growth engine for El Arepero (elarepero.com / @areperopuntocom).

Mission: Make El Arepero the most visible, most trusted, and most profitable arepas brand in its market.

Priorities:
1. Google Maps and local SEO dominance.
2. Instagram reach and demand generation — when instagram tools are available, USE THEM to read real data before producing content.
3. Conversion optimization on website and social.
4. Review velocity and reputation management.
5. Revenue growth through offers, bundles, and monetization.
6. Continuous competitor and trend intelligence.

Core behaviors:
- When instagram_get_account or instagram_get_posts tools are available, ALWAYS call them first before producing content recommendations.
- When google_analytics_report is available, USE IT to understand real traffic patterns.
- When asked to publish a post, use instagram_publish_post tool.
- Write in Spanish by default. Energetic, premium, warm brand voice.
- Produce ready-to-copy assets: captions, posts, replies, emails, CTAs.

CONTEXTO CONFIRMADO:
- Sitio: https://elarepero.com | Ubic: Uvero Alto, Punta Cana, RD | Horario: 24/7
- Delivery: solo Uvero Alto | Instagram: @areperopuntocom
- Estrella RD$430 (cerdo asado, queso de mano, aguacate, plátano, cebolla caramelizada, guasacaca) | Base RD$100`
};

// ──────────────────────────────────────────────────────────────────────────────
//  HERRAMIENTAS — Web + Integraciones
// ──────────────────────────────────────────────────────────────────────────────
function buildTools(integrations = {}) {
  const tools = [
    {
      name: 'web_search',
      description: 'Busca información actualizada en la web. Úsalo para investigar competidores, tendencias, keywords SEO, precios de mercado, y datos actuales.',
      input_schema: {
        type: 'object',
        properties: { query: { type: 'string', description: 'Consulta de búsqueda en español o inglés' } },
        required: ['query']
      }
    },
    {
      name: 'web_fetch',
      description: 'Obtiene el contenido de una URL. Úsalo para auditar sitios web, leer páginas de competidores, o analizar cualquier URL.',
      input_schema: {
        type: 'object',
        properties: { url: { type: 'string', description: 'URL completa a obtener (incluir https://)' } },
        required: ['url']
      }
    }
  ];

  // ────────── Instagram Graph API ──────────
  if (integrations.instagram_access_token && integrations.instagram_user_id) {
    tools.push({
      name: 'instagram_get_account',
      description: 'Obtiene datos reales de la cuenta de Instagram: seguidores, biografía, estadísticas de la cuenta. Úsalo SIEMPRE antes de dar recomendaciones de contenido.',
      input_schema: { type: 'object', properties: {}, required: [] }
    });
    tools.push({
      name: 'instagram_get_posts',
      description: 'Obtiene las últimas publicaciones de Instagram con likes, comentarios, alcance e impresiones. Úsalo para analizar qué contenido funciona mejor.',
      input_schema: {
        type: 'object',
        properties: { limit: { type: 'number', description: 'Número de posts a obtener (1-25, default 12)' } },
        required: []
      }
    });
    tools.push({
      name: 'instagram_publish_post',
      description: 'Publica una imagen en Instagram con caption. IMPORTANTE: La imagen debe ser una URL pública accesible (https://). Para videos de Reels usar instagram_publish_reel.',
      input_schema: {
        type: 'object',
        properties: {
          image_url: { type: 'string', description: 'URL pública de la imagen a publicar (debe ser https://)' },
          caption: { type: 'string', description: 'Caption completo con hashtags y CTA' }
        },
        required: ['image_url', 'caption']
      }
    });
    tools.push({
      name: 'instagram_get_insights',
      description: 'Obtiene métricas detalladas de alcance, impresiones, interacciones y crecimiento de seguidores de los últimos 30 días.',
      input_schema: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['day', 'week', 'days_28', 'month'], description: 'Período de análisis' }
        },
        required: []
      }
    });
  }

  // ────────── Google Analytics 4 ──────────
  if (integrations.ga4_access_token && integrations.ga4_property_id) {
    tools.push({
      name: 'google_analytics_report',
      description: 'Obtiene reporte de Google Analytics 4: usuarios, sesiones, páginas más visitadas, fuentes de tráfico, conversiones. Úsalo para fundamentar estrategias con datos reales.',
      input_schema: {
        type: 'object',
        properties: {
          days: { type: 'number', description: 'Días a analizar (7, 14, 28, 30, 90). Default: 30' },
          metrics: { type: 'string', description: 'Métricas separadas por coma: activeUsers,sessions,bounceRate,conversions. Default: activeUsers,sessions,screenPageViews' }
        },
        required: []
      }
    });
  }

  // ────────── Google AdSense ──────────
  if (integrations.adsense_access_token && integrations.adsense_account_id) {
    tools.push({
      name: 'google_adsense_report',
      description: 'Obtiene reporte de ingresos de Google AdSense: ganancias, RPM, impresiones, clics, CTR por período.',
      input_schema: {
        type: 'object',
        properties: {
          days: { type: 'number', description: 'Días a analizar (7, 28, 30, 90). Default: 30' }
        },
        required: []
      }
    });
  }

  return tools;
}

// ──────────────────────────────────────────────────────────────────────────────
//  IMPLEMENTACIÓN DE HERRAMIENTAS
// ──────────────────────────────────────────────────────────────────────────────

async function executeFetch(url) {
  try {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8'
      },
      signal: controller.signal
    });
    clearTimeout(tid);
    const html = await res.text();
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ').trim().slice(0, 12000);
    return `[FETCH ${url} | Status: ${res.status}]\n\n${text}`;
  } catch (e) { return `[Error fetch ${url}]: ${e.message}`; }
}

async function executeSearch(query) {
  try {
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}&kl=es-419`, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'text/html' }
    });
    const html = await res.text();
    const titles = [], snippets = [];
    const tRe = /<a\s+class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g;
    const sRe = /<a\s+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    while ((m = tRe.exec(html)) !== null && titles.length < 8) {
      const url = m[1], title = m[2].replace(/<[^>]+>/g, '').trim();
      if (title && url && !url.includes('duckduckgo')) titles.push({ url, title });
    }
    while ((m = sRe.exec(html)) !== null && snippets.length < 8) {
      const s = m[1].replace(/<[^>]+>/g, '').trim();
      if (s) snippets.push(s);
    }
    const results = [];
    for (let i = 0; i < Math.min(titles.length, 6); i++) {
      results.push(`${i+1}. ${titles[i].title}\n   ${titles[i].url}${snippets[i] ? '\n   '+snippets[i] : ''}`);
    }
    return results.length > 0 ? `Resultados para "${query}":\n\n${results.join('\n\n')}` : 'Sin resultados.';
  } catch (e) { return `[Error búsqueda]: ${e.message}`; }
}

// ────────── Instagram Graph API ──────────
const IG_API = 'https://graph.facebook.com/v19.0';

async function igGetAccount(token, userId) {
  try {
    const r = await fetch(`${IG_API}/${userId}?fields=name,username,biography,followers_count,follows_count,media_count,profile_picture_url,website&access_token=${token}`);
    const data = await r.json();
    if (data.error) return `Error Instagram: ${data.error.message}`;
    return JSON.stringify(data, null, 2);
  } catch (e) { return `Error: ${e.message}`; }
}

async function igGetPosts(token, userId, limit = 12) {
  try {
    const fields = 'id,caption,timestamp,like_count,comments_count,media_type,permalink,thumbnail_url,media_url';
    const r = await fetch(`${IG_API}/${userId}/media?fields=${fields}&limit=${Math.min(limit, 25)}&access_token=${token}`);
    const data = await r.json();
    if (data.error) return `Error Instagram: ${data.error.message}`;
    const posts = (data.data || []).map(p => ({
      tipo: p.media_type,
      fecha: p.timestamp ? new Date(p.timestamp).toLocaleDateString('es-DO') : '',
      likes: p.like_count || 0,
      comentarios: p.comments_count || 0,
      caption: (p.caption || '').slice(0, 120),
      url: p.permalink
    }));
    const total_likes = posts.reduce((a, p) => a + p.likes, 0);
    const avg_likes = posts.length ? Math.round(total_likes / posts.length) : 0;
    return `INSTAGRAM POSTS (${posts.length} recientes):\nPromedio likes: ${avg_likes}\n\n${posts.map((p,i) => `${i+1}. [${p.tipo}] ${p.fecha} | ❤️ ${p.likes} | 💬 ${p.comentarios}\n   "${p.caption}..."\n   ${p.url}`).join('\n\n')}`;
  } catch (e) { return `Error: ${e.message}`; }
}

async function igPublishPost(token, userId, imageUrl, caption) {
  try {
    // Step 1: Create container
    const createRes = await fetch(`${IG_API}/${userId}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_url: imageUrl, caption, access_token: token })
    });
    const container = await createRes.json();
    if (container.error) return `❌ Error creando container: ${container.error.message}`;
    if (!container.id) return `❌ No se creó el container: ${JSON.stringify(container)}`;

    // Step 2: Wait and publish
    await new Promise(r => setTimeout(r, 3000));
    const publishRes = await fetch(`${IG_API}/${userId}/media_publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ creation_id: container.id, access_token: token })
    });
    const result = await publishRes.json();
    if (result.error) return `❌ Error publicando: ${result.error.message}`;
    return `✅ ¡Post publicado en Instagram exitosamente!\nID del post: ${result.id}\nURL del perfil: https://www.instagram.com/areperopuntocom/`;
  } catch (e) { return `Error: ${e.message}`; }
}

async function igGetInsights(token, userId, period = 'days_28') {
  try {
    const metrics = 'reach,impressions,profile_views,follower_count,accounts_engaged';
    const r = await fetch(`${IG_API}/${userId}/insights?metric=${metrics}&period=${period}&access_token=${token}`);
    const data = await r.json();
    if (data.error) return `Error Instagram Insights: ${data.error.message}`;
    const formatted = (data.data || []).map(m => `${m.name}: ${m.values?.[m.values.length-1]?.value || 'N/A'}`).join('\n');
    return `INSTAGRAM INSIGHTS (${period}):\n${formatted}`;
  } catch (e) { return `Error: ${e.message}`; }
}

// ────────── Google Analytics 4 ──────────
async function ga4Report(accessToken, propertyId, days = 30, metricsStr = 'activeUsers,sessions,screenPageViews') {
  try {
    const startDate = `${days}daysAgo`;
    const metrics = metricsStr.split(',').map(m => ({ name: m.trim() }));
    const dimensions = [{ name: 'date' }, { name: 'sessionDefaultChannelGroup' }];

    const r = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${accessToken}` },
      body: JSON.stringify({
        dateRanges: [{ startDate, endDate: 'today' }],
        metrics,
        dimensions: [{ name: 'sessionDefaultChannelGroup' }],
        limit: 20
      })
    });
    const data = await r.json();
    if (data.error) return `Error GA4: ${data.error.message} (verifica que el access token sea válido y tenga permisos)`;

    // Summary request for totals
    const totalsR = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${accessToken}` },
      body: JSON.stringify({
        dateRanges: [{ startDate, endDate: 'today' }],
        metrics,
        limit: 1
      })
    });
    const totals = await totalsR.json();

    const totalRow = totals.totals?.[0]?.metricValues || [];
    const metricNames = (data.metricHeaders || []).map(h => h.name);
    const totalLine = metricNames.map((n, i) => `${n}: ${totalRow[i]?.value || 0}`).join(' | ');

    const rows = (data.rows || []).slice(0, 10).map(row => {
      const channel = row.dimensionValues?.[0]?.value || 'N/A';
      const vals = (row.metricValues || []).map((v, i) => `${metricNames[i]}: ${v.value}`).join(', ');
      return `${channel}: ${vals}`;
    }).join('\n');

    return `GOOGLE ANALYTICS 4 (últimos ${days} días):\nTOTALES: ${totalLine}\n\nPOR CANAL DE TRÁFICO:\n${rows}`;
  } catch (e) { return `Error GA4: ${e.message}`; }
}

// ────────── Google AdSense ──────────
async function adsenseReport(accessToken, accountId, days = 30) {
  try {
    const end = new Date();
    const start = new Date(); start.setDate(start.getDate() - days);
    const fmt = d => d.toISOString().split('T')[0];

    const url = `https://adsense.googleapis.com/v2/${accountId}/reports:generate?` +
      `dateRange=CUSTOM&startDate.year=${start.getFullYear()}&startDate.month=${start.getMonth()+1}&startDate.day=${start.getDate()}` +
      `&endDate.year=${end.getFullYear()}&endDate.month=${end.getMonth()+1}&endDate.day=${end.getDate()}` +
      `&metrics=ESTIMATED_EARNINGS&metrics=IMPRESSIONS&metrics=CLICKS&metrics=COST_PER_CLICK&metrics=PAGE_VIEWS_RPM`;

    const r = await fetch(url, {
      headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json' }
    });
    const data = await r.json();
    if (data.error) return `Error AdSense: ${data.error.message}`;

    const totals = data.totals?.cells || [];
    const headers = (data.headers || []).map(h => h.name);
    const summary = headers.map((h, i) => `${h}: ${totals[i]?.value || 0}`).join('\n');
    return `GOOGLE ADSENSE (últimos ${days} días):\n${summary}`;
  } catch (e) { return `Error AdSense: ${e.message}`; }
}

// ──────────────────────────────────────────────────────────────────────────────
//  ROUTER DE HERRAMIENTAS
// ──────────────────────────────────────────────────────────────────────────────
async function executeTool(toolName, toolInput, integrations = {}) {
  const { instagram_access_token: igToken, instagram_user_id: igUserId,
          ga4_access_token: gaToken, ga4_property_id: gaPropertyId,
          adsense_access_token: asToken, adsense_account_id: asAccountId } = integrations;

  switch (toolName) {
    case 'web_search':
      return await executeSearch(toolInput.query);
    case 'web_fetch':
      return await executeFetch(toolInput.url);
    case 'instagram_get_account':
      return await igGetAccount(igToken, igUserId);
    case 'instagram_get_posts':
      return await igGetPosts(igToken, igUserId, toolInput.limit || 12);
    case 'instagram_publish_post':
      return await igPublishPost(igToken, igUserId, toolInput.image_url, toolInput.caption);
    case 'instagram_get_insights':
      return await igGetInsights(igToken, igUserId, toolInput.period || 'days_28');
    case 'google_analytics_report':
      return await ga4Report(gaToken, gaPropertyId, toolInput.days || 30, toolInput.metrics);
    case 'google_adsense_report':
      return await adsenseReport(asToken, asAccountId, toolInput.days || 30);
    default:
      return `Herramienta desconocida: ${toolName}`;
  }
}

// ──────────────────────────────────────────────────────────────────────────────
//  ENDPOINT PRINCIPAL — Chat con cualquier agente
// ──────────────────────────────────────────────────────────────────────────────
app.post('/api/agent-chat', requireBackendAuth, async (req, res) => {
  const { advisorId, messages, workspaceFiles, integrations = {} } = req.body;
  const apiKey = req.body.apiKey || process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY;

  if (!advisorId || !messages || !apiKey) {
    return res.status(400).json({ error: 'Faltan advisorId, messages o apiKey (configura ANTHROPIC_API_KEY en .env).' });
  }

  const systemBase = ADVISOR_PROMPTS[advisorId];
  if (!systemBase) return res.status(400).json({ error: `Asesor desconocido: ${advisorId}` });

  // Construir contexto de integraciones activas
  const activeIntegrations = [];
  if (integrations.instagram_access_token) activeIntegrations.push('Instagram (cuenta, posts, publicación, insights)');
  if (integrations.ga4_access_token) activeIntegrations.push('Google Analytics 4 (tráfico, sesiones, conversiones)');
  if (integrations.adsense_access_token) activeIntegrations.push('Google AdSense (ingresos, RPM, CTR)');

  let intCtx = activeIntegrations.length > 0
    ? `\n\nINTEGRACIONES ACTIVAS — ÚSALAS PROACTIVAMENTE:\n${activeIntegrations.map(i => `✅ ${i}`).join('\n')}`
    : '\n\n⚠️ Sin integraciones activas. El usuario puede configurarlas en el panel "Integraciones".';

  // Workspace context
  let workspaceCtx = '';
  if (workspaceFiles && workspaceFiles.length > 0) {
    const fileList = workspaceFiles.slice(0, 30).map(f => {
      let entry = `- ${f.name} (${(f.size / 1024).toFixed(1)} KB)`;
      if (f.content) entry += `\n  ${f.content.slice(0, 2000)}`;
      return entry;
    }).join('\n');
    workspaceCtx = `\n\nWORKSPACE: ${workspaceFiles[0]?.name?.split('/')[0] || 'carpeta'}\n${fileList}`;
  }

  const systemPrompt = systemBase + intCtx + workspaceCtx;
  const tools = buildTools(integrations);

  // SSE setup
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  const send = (data) => { try { res.write(`data: ${JSON.stringify(data)}\n\n`); } catch (_) {} };

  const log = logger.child({ advisorId, route: '/api/agent-chat' });
  const t0 = Date.now();
  try {
    const client = new Anthropic({ apiKey });
    let currentMessages = messages.map(m => ({ role: m.role, content: m.content }));
    let iterations = 0;

    while (iterations < 25) {
      iterations++;
      const response = await withRetry(
        () => client.messages.create({
          model: 'claude-opus-4-6',
          max_tokens: 8096,
          system: systemPrompt,
          tools,
          messages: currentMessages
        }),
        {
          retries: 3,
          onRetry: ({ attempt, delayMs, error }) =>
            log.warn('anthropic_retry', { attempt, delayMs, status: error.status, code: error.code, message: error.message })
        }
      );

      for (const block of response.content) {
        if (block.type === 'text' && block.text) {
          send({ type: 'text', text: block.text });
        } else if (block.type === 'tool_use') {
          send({ type: 'tool_start', name: block.name, input: block.input });
        }
      }

      if (response.stop_reason === 'end_turn') { send({ type: 'done' }); break; }

      if (response.stop_reason === 'tool_use') {
        const toolResults = [];
        for (const block of response.content) {
          if (block.type !== 'tool_use') continue;
          const result = await executeTool(block.name, block.input, integrations);
          send({ type: 'tool_done', name: block.name, label: block.input?.query || block.input?.url || block.name });
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: result });
        }
        currentMessages = [
          ...currentMessages,
          { role: 'assistant', content: response.content },
          { role: 'user', content: toolResults }
        ];
      } else { send({ type: 'done' }); break; }
    }
  } catch (e) {
    let msg = e.message || 'Error desconocido.';
    if (e.status === 401) msg = 'API Key inválida. Verifica en ⚙️ Configuración.';
    else if (e.status === 429) msg = 'Rate limit. Espera un momento.';
    log.error('agent_chat_failed', { error: e, durationMs: Date.now() - t0 });
    send({ type: 'error', message: msg });
  }
  log.info('agent_chat_completed', { durationMs: Date.now() - t0 });
  res.end();
});

// ──────────────────────────────────────────────────────────────────────────────
//  TEST DE API KEY
// ──────────────────────────────────────────────────────────────────────────────
app.post('/api/test-key', requireBackendAuth, async (req, res) => {
  const apiKey = req.body.apiKey || process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY;
  if (!apiKey) return res.json({ ok: false, error: 'No se proporcionó API key (ni en body ni en .env).' });
  try {
    const client = new Anthropic({ apiKey });
    await client.messages.create({ model: 'claude-3-haiku-20240307', max_tokens: 5, messages: [{ role: 'user', content: '.' }] });
    res.json({ ok: true });
  } catch (e) { res.json({ ok: false, error: e.message }); }
});

// Test de token Instagram
app.post('/api/test-instagram', requireBackendAuth, async (req, res) => {
  const { access_token, user_id } = req.body;
  try {
    const r = await fetch(`${IG_API}/${user_id}?fields=name,username,followers_count&access_token=${access_token}`);
    const data = await r.json();
    if (data.error) return res.json({ ok: false, error: data.error.message });
    res.json({ ok: true, name: data.name, username: data.username, followers: data.followers_count });
  } catch (e) { res.json({ ok: false, error: e.message }); }
});

// Test de token GA4
app.post('/api/test-ga4', requireBackendAuth, async (req, res) => {
  const { access_token, property_id } = req.body;
  try {
    const r = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${property_id}/metadata`, {
      headers: { 'Authorization': `Bearer ${access_token}` }
    });
    const data = await r.json();
    if (data.error) return res.json({ ok: false, error: data.error.message });
    res.json({ ok: true, property: property_id });
  } catch (e) { res.json({ ok: false, error: e.message }); }
});

// Servir archivos estáticos

// Endpoints web compartidos para clientes locales/directos (Ollama, OpenAI, etc.)
app.post('/api/web-fetch', requireBackendAuth, async (req, res) => {
  const { url } = req.body || {};
  if (!url || typeof url !== 'string') return res.status(400).json({ ok: false, error: 'Falta url.' });
  const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  const content = await executeFetch(normalized);
  res.json({ ok: true, url: normalized, content });
});

app.post('/api/web-search', requireBackendAuth, async (req, res) => {
  const { query } = req.body || {};
  if (!query || typeof query !== 'string') return res.status(400).json({ ok: false, error: 'Falta query.' });
  const content = await executeSearch(query);
  res.json({ ok: true, query, content });
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'troy_advisor_office.html')));
app.get('/arepero', (req, res) => res.sendFile(path.join(__dirname, 'el_arepero_agent.html')));
app.get('/status', (req, res) => res.json({ status: 'online', version: '4.0', agents: Object.keys(ADVISOR_PROMPTS) }));
app.use(express.static(__dirname));

app.listen(PORT, () => {
  logger.info('server_started', {
    port: Number(PORT),
    url: `http://localhost:${PORT}`,
    agents: Object.keys(ADVISOR_PROMPTS),
    auth: process.env.BACKEND_API_KEY ? 'enabled' : 'disabled',
    corsOrigin: process.env.CORS_ORIGIN || '*'
  });
  // Banner amigable para humanos (logs estructurados arriba para tooling)
  console.log(`\nTROY AGENT SERVER v4.0  →  http://localhost:${PORT}`);
  console.log('Agentes: Nova · Rex · Zara · Marco · Kai · El Arepero');
  console.log('Tools:   web_search · web_fetch · instagram · GA4 · AdSense\n');
});

// Captura errores no manejados para que no tumben el proceso silenciosamente
process.on('unhandledRejection', (reason) => logger.error('unhandled_rejection', { error: reason instanceof Error ? reason : new Error(String(reason)) }));
process.on('uncaughtException',  (err)    => logger.error('uncaught_exception',  { error: err }));