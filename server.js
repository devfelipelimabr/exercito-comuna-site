'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  generateApiToken,
  sanitizeApiKey,
  normalizeApiKeys,
  createApiV1Handler,
} = require('./lib/api-v1');

const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.join(PUBLIC_DIR, 'uploads');
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();
const GOOGLE_CLIENT_SECRET = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
const GOOGLE_REDIRECT_URI = (process.env.GOOGLE_REDIRECT_URI || '').trim();
const OWNER_EMAIL = 'felipelima85@gmail.com';
const DEFAULT_ALLOWED_EMAILS = (process.env.ADMIN_ALLOWED_EMAILS || OWNER_EMAIL)
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);
const SESSION_COOKIE = 'ec_admin_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
};

function createDefaultSiteConfig() {
  return {
    identidade: {
      logoUrl: '/assets/emblema.jpg',
    },
    hero: {
      eyebrow: 'Movimento anti-neoliberal',
      titulo: 'Quem produz a riqueza merece decidir o seu destino.',
      subtitulo:
        'O Exército Comuna reúne trabalhadoras e trabalhadores dispostos a organizar a resistência contra a lógica de que o mercado vem antes das pessoas.',
      ctaPrimario: 'Quero me alistar',
      ctaSecundario: 'Ler o manifesto',
    },
    ticker: ['FÁBRICA', 'CAMPO', 'COMUNIDADE', 'LUTA'],
    manifesto: {
      subtitulo: 'Trabalho não é mercadoria: a dignidade não cabe no algoritmo',
      paragrafo1:
        'As plataformas digitais prometem autonomia, mas para milhões de trabalhadores a realidade é de jornadas exaustivas, rendimentos incertos e custos transferidos para quem trabalha. Algoritmos que decidem tarifas, tarefas e bloqueios sem transparência são uma relação de poder, e a resposta à fragmentação não é o isolamento: é a organização coletiva.',
      paragrafo2:
        'Reivindicamos remuneração justa e transparente, proteção social efetiva, segurança no trabalho, direito à organização, transparência algorítmica, proteção contra bloqueios arbitrários e participação dos trabalhadores nas decisões que afetam sua vida.',
      citacao:
        '“O trabalho tem valor. Quem trabalha tem direitos. E nenhum algoritmo está acima da dignidade humana.”',
      pdfUrl: '/assets/Manifesto_Exercito_Comuna_Trabalho_Plataformas.pdf',
    },
    apoio: {
      descricao:
        'Toda contribuição ajuda a manter a organização, os materiais de formação e as ações nas ruas. Envie qualquer valor pela chave PIX abaixo.',
      chavePix: 'exercitocomuna@gmail.com',
      recebedor: 'Ajude a fortalecer nossa causa 🚩',
    },
    alistamento: {
      aberto: true,
      titulo: 'Alistamento aberto',
      subtitulo:
        'Deixe seu e-mail e WhatsApp e receba as próximas convocações do movimento.',
    },
    redes: {
      telegramHandle: '@exercitocomuna',
      telegramUrl: 'https://t.me/exercitocomuna',
      instagramHandle: '@exercitocomuna',
      instagramUrl: 'https://instagram.com/exercitocomuna',
    },
  };
}

function createDefaultStore() {
  return {
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    siteConfig: createDefaultSiteConfig(),
    alistamentos: [],
    noticias: [],
    comentarios: [],
    enquete: {
      id: 'assembleia-prioridade-2026',
      ativa: true,
      pergunta: 'Qual pauta deve ser prioridade na próxima assembleia?',
      criadaEm: new Date().toISOString(),
      opcoes: [
        { id: 'salario', texto: 'Salário e emprego', votos: 0 },
        { id: 'moradia', texto: 'Moradia', votos: 0 },
        { id: 'saude', texto: 'Saúde pública', votos: 0 },
        { id: 'educacao', texto: 'Educação', votos: 0 },
      ],
      votantes: {},
    },
    enquetesHistorico: [],
    apiKeys: [],
  };
}

function mergeDeep(target, source) {
  const out = { ...target };
  if (!source || typeof source !== 'object') return out;
  for (const key of Object.keys(target)) {
    if (
      target[key] &&
      typeof target[key] === 'object' &&
      !Array.isArray(target[key]) &&
      source[key] &&
      typeof source[key] === 'object' &&
      !Array.isArray(source[key])
    ) {
      out[key] = mergeDeep(target[key], source[key]);
    } else if (typeof source[key] !== 'undefined') {
      out[key] = source[key];
    }
  }
  return out;
}

function ensureAdminUsers(rawUsers, legacyEmails = []) {
  const byEmail = new Map();
  const nowIso = new Date().toISOString();

  if (Array.isArray(rawUsers)) {
    rawUsers.forEach((u) => {
      const email = String(u?.email || '').trim().toLowerCase();
      if (!email) return;
      const isOwner = email === OWNER_EMAIL;
      byEmail.set(email, {
        email,
        nome: String(u?.nome || (isOwner ? 'Felipe Lima' : '')).trim().slice(0, 120),
        cargo: String(u?.cargo || (isOwner ? 'Administrador Principal' : 'Administrador')).trim().slice(0, 80),
        ativo: isOwner ? true : u?.ativo !== false,
        protegido: isOwner,
        adicionadoEm: u?.adicionadoEm || nowIso,
        ultimoAcessoEm: u?.ultimoAcessoEm || null,
      });
    });
  }

  const seedEmails = [...DEFAULT_ALLOWED_EMAILS, ...(Array.isArray(legacyEmails) ? legacyEmails : [])];
  seedEmails.forEach((raw) => {
    const email = String(raw || '').trim().toLowerCase();
    if (!email || byEmail.has(email)) return;
    const isOwner = email === OWNER_EMAIL;
    byEmail.set(email, {
      email,
      nome: isOwner ? 'Felipe Lima' : '',
      cargo: isOwner ? 'Administrador Principal' : 'Administrador',
      ativo: true,
      protegido: isOwner,
      adicionadoEm: nowIso,
      ultimoAcessoEm: null,
    });
  });

  if (!byEmail.has(OWNER_EMAIL)) {
    byEmail.set(OWNER_EMAIL, {
      email: OWNER_EMAIL,
      nome: 'Felipe Lima',
      cargo: 'Administrador Principal',
      ativo: true,
      protegido: true,
      adicionadoEm: nowIso,
      ultimoAcessoEm: null,
    });
  } else {
    const owner = byEmail.get(OWNER_EMAIL);
    owner.ativo = true;
    owner.protegido = true;
  }

  return Array.from(byEmail.values()).sort((a, b) => {
    if (a.protegido && !b.protegido) return -1;
    if (!a.protegido && b.protegido) return 1;
    return new Date(b.adicionadoEm || 0) - new Date(a.adicionadoEm || 0);
  });
}

function slugify(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function ensureUniqueSlug(desired, existingList, excludeId = null) {
  const base = slugify(desired) || 'reportagem';
  const taken = new Set(
    (existingList || [])
      .filter((n) => n && n.id !== excludeId && typeof n.slug === 'string' && n.slug)
      .map((n) => n.slug)
  );
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

function sanitizeFontes(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((f) => {
      if (!f || typeof f !== 'object') return null;
      const titulo = typeof f.titulo === 'string' ? f.titulo.trim().slice(0, 220) : '';
      const url = typeof f.url === 'string' ? sanitizeSafeUrl(f.url) : '';
      if (!titulo) return null;
      return { titulo, url };
    })
    .filter(Boolean)
    .slice(0, 20);
}

function loadStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

    if (!fs.existsSync(STORE_PATH)) {
      const initial = createDefaultStore();
      initial.adminUsers = ensureAdminUsers([], DEFAULT_ALLOWED_EMAILS);
      saveStore(initial);
      return initial;
    }

    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    const defaults = createDefaultStore();

    const normalizedNoticias = [];
    if (Array.isArray(parsed.noticias)) {
      for (const n of parsed.noticias) {
        const id = n.id || crypto.randomUUID();
        const titulo = n.titulo || '';
        const link = n.link || '';
        const tipo =
          n.tipo === 'autoral' || n.tipo === 'externa'
            ? n.tipo
            : link
            ? 'externa'
            : 'autoral';
        const slug = ensureUniqueSlug(n.slug || titulo || id, normalizedNoticias, id);
        normalizedNoticias.push({
          id,
          tipo,
          slug,
          titulo,
          subtitulo: typeof n.subtitulo === 'string' ? n.subtitulo : '',
          categoria: typeof n.categoria === 'string' && n.categoria.trim() ? n.categoria.trim() : 'Reportagem',
          autor: typeof n.autor === 'string' && n.autor.trim() ? n.autor.trim() : 'Redação Exército Comuna',
          resumo: n.resumo || '',
          conteudo: typeof n.conteudo === 'string' ? n.conteudo : '',
          analiseEditorial: typeof n.analiseEditorial === 'string' ? n.analiseEditorial : '',
          fontes: sanitizeFontes(n.fontes),
          imagem: n.imagem || '',
          link,
          status: n.status || 'publicada',
          publicadaEm: n.publicadaEm || new Date().toISOString(),
        });
      }
    }

    const normalized = {
      sessionSecret: parsed.sessionSecret || defaults.sessionSecret,
      siteConfig: mergeDeep(defaults.siteConfig, parsed.siteConfig),
      adminUsers: ensureAdminUsers(parsed.adminUsers, parsed.allowedAdminEmails),
      alistamentos: Array.isArray(parsed.alistamentos)
        ? parsed.alistamentos.map((a) => ({
            id: a.id || crypto.randomUUID(),
            email: a.email || '',
            whatsapp: a.whatsapp || '',
            status: a.status || 'novo',
            nucleo: a.nucleo || '',
            notas: a.notas || '',
            criadoEm: a.criadoEm || new Date().toISOString(),
          }))
        : [],
      noticias: normalizedNoticias,
      comentarios: Array.isArray(parsed.comentarios)
        ? parsed.comentarios
            .filter((c) => c && typeof c === 'object')
            .map((c) => ({
              id: c.id || crypto.randomUUID(),
              noticiaId: String(c.noticiaId || ''),
              noticiaSlug: String(c.noticiaSlug || ''),
              noticiaTitulo: String(c.noticiaTitulo || ''),
              nome: String(c.nome || '').trim().slice(0, 80),
              cidade: String(c.cidade || '').trim().slice(0, 80),
              mensagem: String(c.mensagem || '').trim().slice(0, 1500),
              status:
                c.status === 'aprovado' || c.status === 'rejeitado' ? c.status : 'pendente',
              criadoEm: c.criadoEm || new Date().toISOString(),
              moderadoEm: c.moderadoEm || null,
              moderadoPor: c.moderadoPor || null,
            }))
        : [],
      enquete: parsed.enquete || defaults.enquete,
      enquetesHistorico: Array.isArray(parsed.enquetesHistorico) ? parsed.enquetesHistorico : [],
      apiKeys: normalizeApiKeys(parsed.apiKeys, OWNER_EMAIL),
    };

    if (!normalized.enquete.votantes || typeof normalized.enquete.votantes !== 'object') {
      normalized.enquete.votantes = {};
    }
    return normalized;
  } catch (err) {
    console.error('Erro ao carregar dados, usando padrão:', err.message);
    const fallback = createDefaultStore();
    fallback.adminUsers = ensureAdminUsers([], DEFAULT_ALLOWED_EMAILS);
    return fallback;
  }
}

function saveStore(data) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

let store = loadStore();
const commentRateLimit = new Map();

// --- Session Revocation & OAuth Single-Use State Stores ---
const revokedSessionNonces = new Map(); // nonce -> expMs
const consumedOAuthStates = new Map(); // stateNonce -> expMs

function pruneExpiringMap(map, maxEntries = 2000) {
  const now = Date.now();
  for (const [k, exp] of map.entries()) {
    if (exp <= now) map.delete(k);
  }
  while (map.size > maxEntries) {
    const firstKey = map.keys().next().value;
    map.delete(firstKey);
  }
}

function revokeSessionToken(token) {
  const decoded = decodeSessionToken(token);
  if (!decoded || !decoded.nonce) return;
  pruneExpiringMap(revokedSessionNonces);
  revokedSessionNonces.set(decoded.nonce, decoded.exp || Date.now() + SESSION_TTL_MS);
}

function signSessionToken(user) {
  const payload = JSON.stringify({
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
    nonce: crypto.randomBytes(12).toString('hex'),
    user,
  });
  const encoded = Buffer.from(payload).toString('base64url');
  const sig = crypto
    .createHmac('sha256', store.sessionSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function decodeSessionToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expected = crypto
    .createHmac('sha256', store.sessionSecret)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    if (parsed.nonce && revokedSessionNonces.has(parsed.nonce)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  header.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx === -1) return;
    const key = pair.slice(0, idx).trim();
    const rawVal = pair.slice(idx + 1).trim();
    if (!key) return;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  });
  return cookies;
}

function getSessionUser(req) {
  const cookies = parseCookies(req);
  if (!cookies[SESSION_COOKIE]) return null;
  const decoded = decodeSessionToken(cookies[SESSION_COOKIE]);
  if (!decoded || !decoded.user || decoded.user.method !== 'google' || !decoded.user.email) {
    return null;
  }
  const email = String(decoded.user.email).trim().toLowerCase();
  if (!getAllowedAdminEmails().includes(email)) {
    return null;
  }
  return decoded.user;
}

function isGoogleOAuthConfigured() {
  return Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);
}

function createOAuthState() {
  const payload = `${Date.now()}.${crypto.randomBytes(16).toString('hex')}`;
  const sig = crypto
    .createHmac('sha256', store.sessionSecret)
    .update(`oauth:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function consumeOAuthState(stateParam) {
  if (typeof stateParam !== 'string') return false;
  const parts = stateParam.split('.');
  if (parts.length !== 3) return false;
  const [tsStr, nonce, sig] = parts;
  const ts = Number(tsStr);
  if (!Number.isFinite(ts) || !nonce || !sig) return false;
  const ttlMs = 10 * 60 * 1000; // 10 min window
  if (Date.now() - ts > ttlMs || ts > Date.now() + 60 * 1000) return false;
  const expected = crypto
    .createHmac('sha256', store.sessionSecret)
    .update(`oauth:${tsStr}.${nonce}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  pruneExpiringMap(consumedOAuthStates);
  if (consumedOAuthStates.has(nonce)) return false;
  consumedOAuthStates.set(nonce, ts + ttlMs);
  return true;
}

function getAllowedAdminEmails() {
  const active = (Array.isArray(store.adminUsers) ? store.adminUsers : [])
    .filter((u) => u && u.email && (u.ativo !== false || u.email === OWNER_EMAIL))
    .map((u) => String(u.email).trim().toLowerCase());
  return [...new Set([OWNER_EMAIL, ...active])];
}

function getRequestOrigin(req) {
  const proto = req.headers['x-forwarded-proto']?.split(',')[0]?.trim() || 'http';
  const host = req.headers['x-forwarded-host']?.split(',')[0]?.trim() || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function isSameOriginRequest(req) {
  const expectedOrigin = getRequestOrigin(req).toLowerCase();
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim().toLowerCase() : '';
  if (originHeader) {
    return originHeader === expectedOrigin;
  }
  const refererHeader = typeof req.headers.referer === 'string' ? req.headers.referer.trim().toLowerCase() : '';
  if (refererHeader) {
    return refererHeader.startsWith(`${expectedOrigin}/`) || refererHeader === expectedOrigin;
  }
  // Non-browser clients (e.g. curl) without Origin/Referer are allowed only when not cross-site
  return true;
}

function sanitizeSafeUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function getGoogleRedirectUri(req) {
  if (GOOGLE_REDIRECT_URI) return GOOGLE_REDIRECT_URI;
  return `${getRequestOrigin(req)}/api/admin/auth/google/callback`;
}

function buildCookie(req, name, value, maxAgeSec) {
  const isHttps = req.headers['x-forwarded-proto']?.split(',')[0]?.trim() === 'https';
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${isHttps ? '; Secure' : ''}`;
}

function redirect(res, location, extraHeaders = {}) {
  res.writeHead(302, {
    Location: location,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end();
}

// --- HTTP Helpers ---
function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

function sanitizeWhatsapp(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\D/g, '');
}

function buildPublicPoll(voterKey) {
  const poll = store.enquete;
  if (!poll || !poll.ativa) {
    return { ativa: false, enquete: null };
  }
  const totalVotos = poll.opcoes.reduce((acc, opt) => acc + (Number(opt.votos) || 0), 0);
  const votoDoUsuario = voterKey && poll.votantes[voterKey] ? poll.votantes[voterKey] : null;
  return {
    ativa: true,
    enquete: {
      id: poll.id,
      pergunta: poll.pergunta,
      totalVotos,
      votoDoUsuario,
      opcoes: poll.opcoes.map((opt) => ({
        id: opt.id,
        texto: opt.texto,
        votos: Number(opt.votos) || 0,
      })),
    },
  };
}

function buildAdminOverview() {
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
  const recentAlistamentos = store.alistamentos.filter(
    (a) => new Date(a.criadoEm || 0).getTime() >= sevenDaysAgo
  ).length;
  const publicadas = store.noticias.filter((n) => n.status !== 'rascunho').length;
  const rascunhos = store.noticias.length - publicadas;
  const poll = store.enquete;
  const totalVotos = poll
    ? poll.opcoes.reduce((acc, opt) => acc + (Number(opt.votos) || 0), 0)
    : 0;

  const usuarios = ensureAdminUsers(store.adminUsers);
  const totalUsuariosAtivos = usuarios.filter((u) => u.ativo).length;
  const comentariosList = Array.isArray(store.comentarios) ? store.comentarios : [];
  const comentariosPendentes = comentariosList.filter((c) => c.status === 'pendente').length;
  const comentariosAprovados = comentariosList.filter((c) => c.status === 'aprovado').length;
  const statusRank = { pendente: 0, aprovado: 1, rejeitado: 2 };
  const comentariosSorted = [...comentariosList].sort((a, b) => {
    const r = (statusRank[a.status] ?? 9) - (statusRank[b.status] ?? 9);
    if (r !== 0) return r;
    return new Date(b.criadoEm || 0) - new Date(a.criadoEm || 0);
  });

  return {
    ok: true,
    stats: {
      totalAlistamentos: store.alistamentos.length,
      alistamentosUltimos7Dias: recentAlistamentos,
      noticiasPublicadas: publicadas,
      noticiasRascunho: rascunhos,
      comentariosPendentes,
      comentariosAprovados,
      totalComentarios: comentariosList.length,
      totalVotosEnquete: totalVotos,
      enqueteAtiva: Boolean(poll && poll.ativa),
      alistamentoAberto: Boolean(store.siteConfig.alistamento.aberto),
      totalUsuariosAtivos,
    },
    usuarios,
    alistamentos: [...store.alistamentos].sort(
      (a, b) => new Date(b.criadoEm || 0) - new Date(a.criadoEm || 0)
    ),
    noticias: [...store.noticias].sort(
      (a, b) => new Date(b.publicadaEm || 0) - new Date(a.publicadaEm || 0)
    ),
    comentarios: comentariosSorted,
    enquete: {
      id: poll.id,
      ativa: Boolean(poll.ativa),
      pergunta: poll.pergunta,
      criadaEm: poll.criadaEm || null,
      totalVotos,
      opcoes: poll.opcoes.map((o) => ({ id: o.id, texto: o.texto, votos: Number(o.votos) || 0 })),
    },
    enquetesHistorico: store.enquetesHistorico,
    siteConfig: store.siteConfig,
    apiKeys: (Array.isArray(store.apiKeys) ? store.apiKeys : [])
      .map(sanitizeApiKey)
      .filter(Boolean)
      .sort((a, b) => new Date(b.criadoEm || 0) - new Date(a.criadoEm || 0)),
  };
}

const apiV1Handler = createApiV1Handler({
  getStore: () => store,
  saveStore,
  ensureAdminUsers,
  getAllowedAdminEmails,
  buildAdminOverview,
  readJsonBody,
  isValidEmail,
  sanitizeWhatsapp,
  sanitizeSafeUrl,
  sanitizeFontes,
  ensureUniqueSlug,
  mergeDeep,
  getPublicOrigin,
  UPLOADS_DIR,
});

function serveStaticFile(req, res, pathname) {
  let targetPath = pathname === '/' ? '/index.html' : pathname;
  if (targetPath === '/admin' || targetPath === '/admin/') {
    targetPath = '/admin.html';
  }

  let decoded;
  try {
    decoded = decodeURIComponent(targetPath);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Requisição inválida.');
    return;
  }

  const normalized = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, normalized);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Acesso negado.');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Página não encontrada.');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isAsset = decoded.startsWith('/assets/') || decoded.startsWith('/uploads/');
    const isAdminPage = decoded === '/admin.html';
    const headers = {
      'Content-Type': contentType,
      'Content-Length': stats.size,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': isAdminPage ? 'no-referrer' : 'strict-origin-when-cross-origin',
      'X-Frame-Options': isAdminPage ? 'DENY' : 'SAMEORIGIN',
      'Cache-Control': isAsset ? 'public, max-age=86400' : 'no-cache',
    };
    if (isAdminPage) {
      headers['Content-Security-Policy'] =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' https: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
    }

    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;

  // --- Portal REST API v1 (/api/v1/*) ---
  if (pathname === '/api/v1' || pathname.startsWith('/api/v1/')) {
    return apiV1Handler.handleApiV1(req, res, url);
  }

  // --- Public APIs ---
  if (pathname === '/health' && req.method === 'GET') {
    return sendJson(res, 200, { status: 'ok', service: 'exercito-comuna-site' });
  }

  if (pathname === '/api/site-config' && req.method === 'GET') {
    return sendJson(res, 200, { config: store.siteConfig });
  }

  if (pathname === '/api/alistamentos/count' && req.method === 'GET') {
    return sendJson(res, 200, {
      count: store.alistamentos.length,
      aberto: Boolean(store.siteConfig.alistamento.aberto),
    });
  }

  if (pathname === '/api/alistamentos' && req.method === 'POST') {
    if (!store.siteConfig.alistamento.aberto) {
      return sendJson(res, 403, {
        ok: false,
        error: 'O alistamento está temporariamente pausado.',
      });
    }
    try {
      const body = await readJsonBody(req, 32 * 1024);
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const whatsappRaw = typeof body.whatsapp === 'string' ? body.whatsapp.trim() : '';
      const whatsappDigits = sanitizeWhatsapp(whatsappRaw);

      if (!isValidEmail(email)) {
        return sendJson(res, 400, { ok: false, error: 'Informe um e-mail válido.' });
      }
      if (whatsappDigits.length < 10 || whatsappDigits.length > 15) {
        return sendJson(res, 400, {
          ok: false,
          error: 'Informe um WhatsApp válido com DDD (10 a 15 dígitos).',
        });
      }

      const existing = store.alistamentos.find((item) => item.email === email);
      if (existing) {
        return sendJson(res, 200, {
          ok: true,
          duplicate: true,
          count: store.alistamentos.length,
          message: 'Este e-mail já está alistado no movimento. Obrigado pela soma!',
        });
      }

      store.alistamentos.push({
        id: crypto.randomUUID(),
        email,
        whatsapp: whatsappRaw,
        status: 'novo',
        nucleo: '',
        notas: '',
        criadoEm: new Date().toISOString(),
      });
      saveStore(store);

      return sendJson(res, 201, {
        ok: true,
        duplicate: false,
        count: store.alistamentos.length,
        message: 'Alistamento confirmado! Em breve você receberá as próximas convocações.',
      });
    } catch (err) {
      const code = err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
      return sendJson(res, code, { ok: false, error: 'Não foi possível processar o alistamento.' });
    }
  }

  if (pathname === '/api/enquete' && req.method === 'GET') {
    const voterKey = (searchParams.get('votante') || '').trim();
    return sendJson(res, 200, buildPublicPoll(voterKey));
  }

  if (pathname === '/api/enquete/votar' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req, 16 * 1024);
      const optionId = typeof body.optionId === 'string' ? body.optionId.trim() : '';
      const voterKey = typeof body.voterKey === 'string' ? body.voterKey.trim() : '';

      if (!store.enquete || !store.enquete.ativa) {
        return sendJson(res, 404, { ok: false, error: 'Nenhuma enquete ativa no momento.' });
      }
      if (!voterKey || voterKey.length < 8 || voterKey.length > 100) {
        return sendJson(res, 400, { ok: false, error: 'Identificador de votante inválido.' });
      }
      if (store.enquete.votantes[voterKey]) {
        return sendJson(res, 409, {
          ok: false,
          error: 'Você já votou nesta enquete.',
          ...buildPublicPoll(voterKey),
        });
      }

      const option = store.enquete.opcoes.find((opt) => opt.id === optionId);
      if (!option) {
        return sendJson(res, 400, { ok: false, error: 'Opção de voto inválida.' });
      }

      option.votos = (Number(option.votos) || 0) + 1;
      store.enquete.votantes[voterKey] = option.id;
      saveStore(store);

      return sendJson(res, 200, { ok: true, ...buildPublicPoll(voterKey) });
    } catch {
      return sendJson(res, 400, { ok: false, error: 'Não foi possível registrar seu voto.' });
    }
  }

  if (pathname === '/api/noticias' && req.method === 'GET') {
    const published = store.noticias
      .filter((n) => n.status !== 'rascunho')
      .sort((a, b) => new Date(b.publicadaEm || 0) - new Date(a.publicadaEm || 0));
    return sendJson(res, 200, { noticias: published });
  }

  // Public Community Comments on Autoral Articles
  const commentRouteMatch = pathname.match(/^\/api\/noticias\/([^/]+)\/comentarios$/);
  if (commentRouteMatch) {
    let slug = '';
    try {
      slug = decodeURIComponent(commentRouteMatch[1]).trim();
    } catch {
      slug = '';
    }
    const noticia = store.noticias.find(
      (n) => n.slug === slug && n.status !== 'rascunho' && n.tipo !== 'externa'
    );
    if (!noticia) {
      return sendJson(res, 404, { ok: false, error: 'Reportagem não encontrada.' });
    }

    if (req.method === 'GET') {
      const approved = (store.comentarios || [])
        .filter((c) => c.noticiaId === noticia.id && c.status === 'aprovado')
        .sort((a, b) => new Date(b.criadoEm || 0) - new Date(a.criadoEm || 0))
        .map((c) => ({
          id: c.id,
          nome: c.nome,
          cidade: c.cidade,
          mensagem: c.mensagem,
          criadoEm: c.criadoEm,
        }));
      return sendJson(res, 200, { ok: true, comentarios: approved });
    }

    if (req.method === 'POST') {
      const ip = getClientIp(req);
      const now = Date.now();
      const windowMs = 10 * 60 * 1000;
      const bucket = commentRateLimit.get(ip) || [];
      const recent = bucket.filter((ts) => now - ts < windowMs);
      if (recent.length >= 5) {
        return sendJson(res, 429, {
          ok: false,
          error: 'Muitos comentários enviados em pouco tempo. Aguarde alguns minutos.',
        });
      }

      try {
        const body = await readJsonBody(req, 32 * 1024);
        // Honeypot check (bots filling hidden field)
        if (typeof body.website === 'string' && body.website.trim()) {
          return sendJson(res, 201, {
            ok: true,
            message: 'Comentário enviado! Ele será publicado após aprovação da moderação.',
          });
        }

        const nome = typeof body.nome === 'string' ? body.nome.trim() : '';
        const cidade = typeof body.cidade === 'string' ? body.cidade.trim().slice(0, 80) : '';
        const mensagem = typeof body.mensagem === 'string' ? body.mensagem.trim() : '';

        if (nome.length < 2 || nome.length > 80) {
          return sendJson(res, 400, {
            ok: false,
            error: 'Informe seu nome ou apelido (entre 2 e 80 caracteres).',
          });
        }
        if (mensagem.length < 5 || mensagem.length > 1500) {
          return sendJson(res, 400, {
            ok: false,
            error: 'O comentário deve ter entre 5 e 1500 caracteres.',
          });
        }

        recent.push(now);
        commentRateLimit.set(ip, recent);

        if (!Array.isArray(store.comentarios)) store.comentarios = [];
        const comment = {
          id: crypto.randomUUID(),
          noticiaId: noticia.id,
          noticiaSlug: noticia.slug,
          noticiaTitulo: noticia.titulo,
          nome,
          cidade,
          mensagem,
          status: 'pendente',
          criadoEm: new Date().toISOString(),
          moderadoEm: null,
          moderadoPor: null,
        };
        store.comentarios.unshift(comment);
        saveStore(store);

        return sendJson(res, 201, {
          ok: true,
          message: 'Comentário enviado! Ele será publicado nesta página assim que for aprovado pela moderação.',
        });
      } catch (err) {
        const code = err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
        return sendJson(res, code, { ok: false, error: 'Não foi possível enviar o comentário.' });
      }
    }
  }

  // --- Admin Auth Endpoints ---
  if (pathname === '/api/admin/session' && req.method === 'GET') {
    const user = getSessionUser(req);
    const payload = {
      authenticated: Boolean(user),
      user,
      googleEnabled: isGoogleOAuthConfigured(),
    };
    if (user) {
      payload.redirectUri = getGoogleRedirectUri(req);
      payload.allowedEmails = getAllowedAdminEmails();
    }
    return sendJson(res, 200, payload);
  }

  if (pathname === '/api/admin/auth/google' && req.method === 'GET') {
    if (!isGoogleOAuthConfigured()) {
      return redirect(res, '/admin?auth_error=google_not_configured');
    }
    const stateToken = createOAuthState();
    const params = new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      redirect_uri: getGoogleRedirectUri(req),
      response_type: 'code',
      scope: 'openid email profile',
      state: stateToken,
      prompt: 'select_account',
      access_type: 'online',
    });
    return redirect(res, `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  }

  if (pathname === '/api/admin/auth/google/callback' && req.method === 'GET') {
    if (!isGoogleOAuthConfigured()) {
      console.error('[OAuth] Google não configurado');
      return redirect(res, '/admin?auth_error=google_not_configured');
    }

    const oauthError = searchParams.get('error');
    const code = searchParams.get('code') || '';
    const stateParam = searchParams.get('state') || '';

    if (oauthError) {
      console.error('[OAuth] Erro retornado pelo Google:', oauthError);
      return redirect(res, `/admin?auth_error=oauth_failed&detail=${encodeURIComponent(oauthError)}`);
    }

    if (!code || !consumeOAuthState(stateParam)) {
      console.error('[OAuth] Callback inválido (code ausente ou state expirado/reutilizado)');
      return redirect(res, '/admin?auth_error=oauth_state_invalid');
    }

    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: GOOGLE_CLIENT_ID,
          client_secret: GOOGLE_CLIENT_SECRET,
          redirect_uri: getGoogleRedirectUri(req),
          grant_type: 'authorization_code',
        }),
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.access_token) {
        console.error('[OAuth] Falha ao trocar token:', tokenRes.status, tokenData.error || '', tokenData.error_description || '');
        return redirect(
          res,
          `/admin?auth_error=oauth_token_failed&detail=${encodeURIComponent(tokenData.error || String(tokenRes.status))}`
        );
      }

      const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const profile = await userRes.json();
      const email = String(profile.email || '').trim().toLowerCase();
      const allowed = getAllowedAdminEmails();

      if (!userRes.ok || !email || !profile.email_verified) {
        console.error('[OAuth] Perfil inválido ou e-mail não verificado:', email);
        return redirect(res, '/admin?auth_error=oauth_unverified');
      }

      if (!allowed.includes(email)) {
        console.warn('[OAuth] E-mail não autorizado tentou login:', email);
        return redirect(res, `/admin?auth_error=unauthorized_email&email=${encodeURIComponent(email)}`);
      }

      // Update user's last access timestamp and name if missing
      const existingUser = store.adminUsers.find((u) => u.email === email);
      if (existingUser) {
        existingUser.ultimoAcessoEm = new Date().toISOString();
        if (!existingUser.nome && profile.name) {
          existingUser.nome = String(profile.name).trim().slice(0, 120);
        }
        saveStore(store);
      }

      const sessionToken = signSessionToken({
        email,
        name: String(profile.name || existingUser?.nome || email),
        picture: sanitizeSafeUrl(String(profile.picture || '')),
        method: 'google',
      });
      const sessionCookie = buildCookie(
        req,
        SESSION_COOKIE,
        sessionToken,
        Math.floor(SESSION_TTL_MS / 1000)
      );
      console.log('[OAuth] Login bem-sucedido:', email);
      return redirect(res, '/admin', {
        'Set-Cookie': sessionCookie,
      });
    } catch (err) {
      console.error('[OAuth] Exceção no callback:', err.message);
      return redirect(res, '/admin?auth_error=oauth_failed');
    }
  }

  if (pathname === '/api/admin/logout' && req.method === 'POST') {
    if (!isSameOriginRequest(req)) {
      return sendJson(res, 403, { ok: false, error: 'Origem da requisição não permitida.' });
    }
    const cookies = parseCookies(req);
    if (cookies[SESSION_COOKIE]) {
      revokeSessionToken(cookies[SESSION_COOKIE]);
    }
    const cookie = buildCookie(req, SESSION_COOKIE, '', 0);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookie });
  }

  // --- Protected Admin APIs ---
  if (pathname.startsWith('/api/admin/')) {
    const currentUser = getSessionUser(req);
    if (!currentUser) {
      return sendJson(res, 401, { ok: false, error: 'Sessão expirada ou não autorizada.' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && !isSameOriginRequest(req)) {
      return sendJson(res, 403, { ok: false, error: 'Origem da requisição não permitida (CSRF).' });
    }

    // Overview
    if (pathname === '/api/admin/overview' && req.method === 'GET') {
      return sendJson(res, 200, {
        ...buildAdminOverview(),
        oauth: {
          googleEnabled: isGoogleOAuthConfigured(),
          redirectUri: getGoogleRedirectUri(req),
          allowedEmails: getAllowedAdminEmails(),
        },
      });
    }

    // --- Admin Users CRUD (OWNER_EMAIL is undeletable) ---
    if (pathname === '/api/admin/usuarios' && req.method === 'GET') {
      store.adminUsers = ensureAdminUsers(store.adminUsers);
      return sendJson(res, 200, { ok: true, usuarios: store.adminUsers });
    }

    if (pathname === '/api/admin/usuarios' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 16 * 1024);
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const nome = typeof body.nome === 'string' ? body.nome.trim().slice(0, 120) : '';
        const cargo = typeof body.cargo === 'string' && body.cargo.trim()
          ? body.cargo.trim().slice(0, 80)
          : 'Administrador';

        if (!isValidEmail(email)) {
          return sendJson(res, 400, { ok: false, error: 'Informe um e-mail Google válido.' });
        }
        if (store.adminUsers.some((u) => u.email === email)) {
          return sendJson(res, 409, { ok: false, error: 'Este usuário já está cadastrado.' });
        }

        const newUser = {
          email,
          nome,
          cargo,
          ativo: true,
          protegido: email === OWNER_EMAIL,
          adicionadoEm: new Date().toISOString(),
          ultimoAcessoEm: null,
        };
        store.adminUsers = ensureAdminUsers([...store.adminUsers, newUser]);
        saveStore(store);
        return sendJson(res, 201, { ok: true, usuario: newUser, usuarios: store.adminUsers });
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Dados inválidos para usuário.' });
      }
    }

    if (pathname.startsWith('/api/admin/usuarios/')) {
      const targetEmail = decodeURIComponent(pathname.replace('/api/admin/usuarios/', '')).trim().toLowerCase();
      const idx = store.adminUsers.findIndex((u) => u.email === targetEmail);
      if (idx === -1) {
        return sendJson(res, 404, { ok: false, error: 'Usuário não encontrado.' });
      }

      if (req.method === 'PATCH') {
        try {
          const body = await readJsonBody(req, 16 * 1024);
          const user = store.adminUsers[idx];
          if (targetEmail === OWNER_EMAIL && body.ativo === false) {
            return sendJson(res, 403, {
              ok: false,
              error: `O usuário principal ${OWNER_EMAIL} não pode ser desativado.`,
            });
          }
          if (typeof body.nome === 'string') user.nome = body.nome.trim().slice(0, 120);
          if (typeof body.cargo === 'string' && body.cargo.trim()) {
            user.cargo = body.cargo.trim().slice(0, 80);
          }
          if (typeof body.ativo === 'boolean' && targetEmail !== OWNER_EMAIL) {
            user.ativo = body.ativo;
          }
          store.adminUsers = ensureAdminUsers(store.adminUsers);
          saveStore(store);
          return sendJson(res, 200, { ok: true, usuario: user, usuarios: store.adminUsers });
        } catch {
          return sendJson(res, 400, { ok: false, error: 'Dados inválidos.' });
        }
      }

      if (req.method === 'DELETE') {
        if (targetEmail === OWNER_EMAIL) {
          return sendJson(res, 403, {
            ok: false,
            error: `O usuário principal ${OWNER_EMAIL} é inexcluível.`,
          });
        }
        store.adminUsers.splice(idx, 1);
        store.adminUsers = ensureAdminUsers(store.adminUsers);
        saveStore(store);
        return sendJson(res, 200, { ok: true, usuarios: store.adminUsers });
      }
    }

    // --- Admin API Keys Management ---
    if (pathname === '/api/admin/api-keys' && req.method === 'GET') {
      const apiKeys = (Array.isArray(store.apiKeys) ? store.apiKeys : [])
        .map(sanitizeApiKey)
        .filter(Boolean)
        .sort((a, b) => new Date(b.criadoEm || 0) - new Date(a.criadoEm || 0));
      return sendJson(res, 200, { ok: true, apiKeys });
    }

    if (pathname === '/api/admin/api-keys' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 16 * 1024);
        const nome = typeof body.nome === 'string' ? body.nome.trim() : '';
        if (nome.length < 2 || nome.length > 80) {
          return sendJson(res, 400, {
            ok: false,
            error: 'Informe um nome para a chave entre 2 e 80 caracteres.',
          });
        }

        const { token, prefixo, tokenHash } = generateApiToken();
        const ownerEmail = String(currentUser.email || OWNER_EMAIL).trim().toLowerCase();
        const record = {
          id: crypto.randomUUID(),
          nome,
          prefixo,
          tokenHash,
          ownerEmail,
          criadoEm: new Date().toISOString(),
          ultimoUsoEm: null,
        };
        if (!Array.isArray(store.apiKeys)) store.apiKeys = [];
        store.apiKeys.unshift(record);
        saveStore(store);

        return sendJson(res, 201, {
          ok: true,
          apiKey: sanitizeApiKey(record),
          token,
        });
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Dados inválidos para chave de API.' });
      }
    }

    if (pathname.startsWith('/api/admin/api-keys/') && req.method === 'DELETE') {
      let id = '';
      try {
        id = decodeURIComponent(pathname.replace('/api/admin/api-keys/', '')).trim();
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Identificador de chave inválido.' });
      }
      if (!Array.isArray(store.apiKeys)) store.apiKeys = [];
      const idx = store.apiKeys.findIndex((k) => k.id === id);
      if (idx === -1) {
        return sendJson(res, 404, { ok: false, error: 'Chave de API não encontrada.' });
      }
      store.apiKeys.splice(idx, 1);
      saveStore(store);
      return sendJson(res, 200, { ok: true });
    }

    // Backup JSON download
    if (pathname === '/api/admin/backup' && req.method === 'GET') {
      const safeExport = {
        exportedAt: new Date().toISOString(),
        siteConfig: store.siteConfig,
        adminUsers: store.adminUsers,
        apiKeys: (Array.isArray(store.apiKeys) ? store.apiKeys : [])
          .map(sanitizeApiKey)
          .filter(Boolean),
        alistamentos: store.alistamentos,
        noticias: store.noticias,
        comentarios: store.comentarios || [],
        enquete: store.enquete,
        enquetesHistorico: store.enquetesHistorico,
      };
      const filename = `exercito-comuna-backup-${new Date().toISOString().slice(0, 10)}.json`;
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify(safeExport, null, 2));
      return;
    }

    // Upload image or PDF (base64 data URL)
    if (pathname === '/api/admin/upload' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 6 * 1024 * 1024);
        const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
        const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
        if (!match) {
          return sendJson(res, 400, {
            ok: false,
            error: 'Formato inválido. Envie PNG, JPG, WEBP ou PDF.',
          });
        }
        const mime = match[1];
        const buffer = Buffer.from(match[2], 'base64');
        if (buffer.length > 4 * 1024 * 1024) {
          return sendJson(res, 413, { ok: false, error: 'Arquivo excede o limite de 4 MB.' });
        }
        const extMap = {
          'image/png': '.png',
          'image/jpeg': '.jpg',
          'image/webp': '.webp',
          'application/pdf': '.pdf',
        };
        const ext = extMap[mime];
        if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
        const fileName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
        fs.writeFileSync(path.join(UPLOADS_DIR, fileName), buffer);
        return sendJson(res, 201, { ok: true, url: `/uploads/${fileName}` });
      } catch (err) {
        const code = err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
        return sendJson(res, code, { ok: false, error: 'Falha no upload do arquivo.' });
      }
    }

    // --- Admin Alistamentos CRUD ---
    if (pathname === '/api/admin/alistamentos' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 32 * 1024);
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const whatsapp = typeof body.whatsapp === 'string' ? body.whatsapp.trim() : '';
        const status = ['novo', 'contatado', 'nucleo', 'arquivado'].includes(body.status)
          ? body.status
          : 'novo';
        const nucleo = typeof body.nucleo === 'string' ? body.nucleo.trim().slice(0, 120) : '';
        const notas = typeof body.notas === 'string' ? body.notas.trim().slice(0, 500) : '';

        if (!isValidEmail(email)) {
          return sendJson(res, 400, { ok: false, error: 'Informe um e-mail válido.' });
        }
        if (sanitizeWhatsapp(whatsapp).length < 10) {
          return sendJson(res, 400, { ok: false, error: 'Informe um WhatsApp válido com DDD.' });
        }
        if (store.alistamentos.some((a) => a.email === email)) {
          return sendJson(res, 409, { ok: false, error: 'Este e-mail já está cadastrado.' });
        }

        const entry = {
          id: crypto.randomUUID(),
          email,
          whatsapp,
          status,
          nucleo,
          notas,
          criadoEm: new Date().toISOString(),
        };
        store.alistamentos.push(entry);
        saveStore(store);
        return sendJson(res, 201, { ok: true, alistamento: entry });
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Dados inválidos.' });
      }
    }

    if (pathname.startsWith('/api/admin/alistamentos/')) {
      const id = decodeURIComponent(pathname.replace('/api/admin/alistamentos/', '')).trim();
      const idx = store.alistamentos.findIndex((a) => a.id === id);
      if (idx === -1) {
        return sendJson(res, 404, { ok: false, error: 'Alistamento não encontrado.' });
      }

      if (req.method === 'PATCH') {
        try {
          const body = await readJsonBody(req, 32 * 1024);
          const item = store.alistamentos[idx];
          if (['novo', 'contatado', 'nucleo', 'arquivado'].includes(body.status)) {
            item.status = body.status;
          }
          if (typeof body.nucleo === 'string') item.nucleo = body.nucleo.trim().slice(0, 120);
          if (typeof body.notas === 'string') item.notas = body.notas.trim().slice(0, 500);
          if (typeof body.whatsapp === 'string' && sanitizeWhatsapp(body.whatsapp).length >= 10) {
            item.whatsapp = body.whatsapp.trim();
          }
          saveStore(store);
          return sendJson(res, 200, { ok: true, alistamento: item });
        } catch {
          return sendJson(res, 400, { ok: false, error: 'Dados inválidos.' });
        }
      }

      if (req.method === 'DELETE') {
        store.alistamentos.splice(idx, 1);
        saveStore(store);
        return sendJson(res, 200, { ok: true });
      }
    }

    // --- Admin Notícias CRUD ---
    if (pathname === '/api/admin/noticias' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 512 * 1024);
        const tipo = body.tipo === 'externa' ? 'externa' : 'autoral';
        const titulo = typeof body.titulo === 'string' ? body.titulo.trim() : '';
        const resumo = typeof body.resumo === 'string' ? body.resumo.trim() : '';
        const subtitulo = typeof body.subtitulo === 'string' ? body.subtitulo.trim() : '';
        const categoria =
          typeof body.categoria === 'string' && body.categoria.trim()
            ? body.categoria.trim()
            : 'Reportagem';
        const autor =
          typeof body.autor === 'string' && body.autor.trim()
            ? body.autor.trim()
            : 'Redação Exército Comuna';
        const conteudo = typeof body.conteudo === 'string' ? body.conteudo.trim() : '';
        const analiseEditorial =
          typeof body.analiseEditorial === 'string' ? body.analiseEditorial.trim() : '';
        const fontes = sanitizeFontes(body.fontes);
        const imagem = sanitizeSafeUrl(typeof body.imagem === 'string' ? body.imagem : '');
        const link =
          tipo === 'externa'
            ? sanitizeSafeUrl(typeof body.link === 'string' ? body.link : '')
            : '';
        const status = body.status === 'rascunho' ? 'rascunho' : 'publicada';
        const publicadaEm =
          typeof body.publicadaEm === 'string' && body.publicadaEm.trim()
            ? new Date(body.publicadaEm).toISOString()
            : new Date().toISOString();

        if (!titulo || !resumo) {
          return sendJson(res, 400, { ok: false, error: 'Título e resumo são obrigatórios.' });
        }
        if (tipo === 'externa' && !link) {
          return sendJson(res, 400, {
            ok: false,
            error: 'Informe um link externo válido (https://...) para notícias externas.',
          });
        }

        const slug = ensureUniqueSlug(
          typeof body.slug === 'string' && body.slug.trim() ? body.slug : titulo,
          store.noticias
        );

        const item = {
          id: crypto.randomUUID(),
          tipo,
          slug,
          titulo,
          subtitulo,
          categoria,
          autor,
          resumo,
          conteudo,
          analiseEditorial,
          fontes,
          imagem,
          link,
          status,
          publicadaEm,
        };
        store.noticias.unshift(item);
        saveStore(store);
        return sendJson(res, 201, { ok: true, noticia: item });
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Dados inválidos para notícia.' });
      }
    }

    if (pathname.startsWith('/api/admin/noticias/')) {
      const id = decodeURIComponent(pathname.replace('/api/admin/noticias/', '')).trim();
      const idx = store.noticias.findIndex((n) => n.id === id);
      if (idx === -1) {
        return sendJson(res, 404, { ok: false, error: 'Notícia não encontrada.' });
      }

      if (req.method === 'PUT') {
        try {
          const body = await readJsonBody(req, 512 * 1024);
          const item = store.noticias[idx];
          if (body.tipo === 'autoral' || body.tipo === 'externa') item.tipo = body.tipo;
          if (typeof body.titulo === 'string' && body.titulo.trim()) item.titulo = body.titulo.trim();
          if (typeof body.resumo === 'string' && body.resumo.trim()) item.resumo = body.resumo.trim();
          if (typeof body.subtitulo === 'string') item.subtitulo = body.subtitulo.trim();
          if (typeof body.categoria === 'string') {
            item.categoria = body.categoria.trim() || 'Reportagem';
          }
          if (typeof body.autor === 'string') {
            item.autor = body.autor.trim() || 'Redação Exército Comuna';
          }
          if (typeof body.conteudo === 'string') item.conteudo = body.conteudo.trim();
          if (typeof body.analiseEditorial === 'string') {
            item.analiseEditorial = body.analiseEditorial.trim();
          }
          if (Array.isArray(body.fontes)) {
            item.fontes = sanitizeFontes(body.fontes);
          }
          if (typeof body.imagem === 'string') item.imagem = sanitizeSafeUrl(body.imagem);
          if (typeof body.link === 'string') {
            item.link = item.tipo === 'externa' ? sanitizeSafeUrl(body.link) : '';
          } else if (item.tipo === 'autoral') {
            item.link = '';
          }
          if (typeof body.slug === 'string' && body.slug.trim()) {
            item.slug = ensureUniqueSlug(body.slug, store.noticias, item.id);
          } else if (!item.slug) {
            item.slug = ensureUniqueSlug(item.titulo || item.id, store.noticias, item.id);
          }
          if (body.status === 'rascunho' || body.status === 'publicada') item.status = body.status;
          if (typeof body.publicadaEm === 'string' && body.publicadaEm.trim()) {
            const d = new Date(body.publicadaEm);
            if (!Number.isNaN(d.getTime())) item.publicadaEm = d.toISOString();
          }
          saveStore(store);
          return sendJson(res, 200, { ok: true, noticia: item });
        } catch {
          return sendJson(res, 400, { ok: false, error: 'Dados inválidos.' });
        }
      }

      if (req.method === 'DELETE') {
        store.noticias.splice(idx, 1);
        saveStore(store);
        return sendJson(res, 200, { ok: true });
      }
    }

    // --- Admin Comentários Moderation ---
    if (pathname.startsWith('/api/admin/comentarios/')) {
      const id = decodeURIComponent(pathname.replace('/api/admin/comentarios/', '')).trim();
      if (!Array.isArray(store.comentarios)) store.comentarios = [];
      const idx = store.comentarios.findIndex((c) => c.id === id);
      if (idx === -1) {
        return sendJson(res, 404, { ok: false, error: 'Comentário não encontrado.' });
      }

      if (req.method === 'PATCH') {
        try {
          const body = await readJsonBody(req, 16 * 1024);
          const status = body.status;
          if (!['aprovado', 'rejeitado', 'pendente'].includes(status)) {
            return sendJson(res, 400, { ok: false, error: 'Status de moderação inválido.' });
          }
          const comment = store.comentarios[idx];
          comment.status = status;
          comment.moderadoEm = new Date().toISOString();
          comment.moderadoPor = currentUser?.email || null;
          saveStore(store);
          return sendJson(res, 200, { ok: true, comentario: comment });
        } catch {
          return sendJson(res, 400, { ok: false, error: 'Dados inválidos.' });
        }
      }

      if (req.method === 'DELETE') {
        store.comentarios.splice(idx, 1);
        saveStore(store);
        return sendJson(res, 200, { ok: true });
      }
    }

    // --- Admin Enquete Management ---
    if (pathname === '/api/admin/enquete' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 32 * 1024);
        const ativa = body.ativa !== false;
        const pergunta = typeof body.pergunta === 'string' ? body.pergunta.trim() : '';
        const opcoesRaw = Array.isArray(body.opcoes) ? body.opcoes : [];
        const opcoes = opcoesRaw
          .map((txt, idx) => ({
            id: `opt-${idx + 1}`,
            texto: String(txt || '').trim(),
            votos: 0,
          }))
          .filter((o) => o.texto.length > 0)
          .slice(0, 10);

        if (ativa && (!pergunta || opcoes.length < 2)) {
          return sendJson(res, 400, {
            ok: false,
            error: 'Informe a pergunta e pelo menos 2 opções.',
          });
        }

        // Archive previous poll if it had a question
        if (store.enquete && store.enquete.pergunta) {
          const prevTotal = store.enquete.opcoes.reduce((s, o) => s + (Number(o.votos) || 0), 0);
          store.enquetesHistorico.unshift({
            id: store.enquete.id,
            pergunta: store.enquete.pergunta,
            totalVotos: prevTotal,
            encerradaEm: new Date().toISOString(),
            opcoes: store.enquete.opcoes.map((o) => ({
              id: o.id,
              texto: o.texto,
              votos: Number(o.votos) || 0,
            })),
          });
          store.enquetesHistorico = store.enquetesHistorico.slice(0, 20);
        }

        store.enquete = {
          id: `enquete-${Date.now()}`,
          ativa,
          pergunta,
          criadaEm: new Date().toISOString(),
          opcoes,
          votantes: {},
        };
        saveStore(store);
        return sendJson(res, 200, { ok: true, enquete: store.enquete });
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Dados inválidos para enquete.' });
      }
    }

    if (pathname === '/api/admin/enquete/toggle' && req.method === 'POST') {
      store.enquete.ativa = !store.enquete.ativa;
      saveStore(store);
      return sendJson(res, 200, { ok: true, ativa: store.enquete.ativa });
    }

    if (pathname === '/api/admin/enquete/reset' && req.method === 'POST') {
      store.enquete.opcoes.forEach((o) => {
        o.votos = 0;
      });
      store.enquete.votantes = {};
      saveStore(store);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname.startsWith('/api/admin/enquete/historico/') && req.method === 'DELETE') {
      const id = decodeURIComponent(pathname.replace('/api/admin/enquete/historico/', '')).trim();
      store.enquetesHistorico = store.enquetesHistorico.filter((h) => h.id !== id);
      saveStore(store);
      return sendJson(res, 200, { ok: true });
    }

    // --- Admin Site Config ---
    if (pathname === '/api/admin/config' && req.method === 'PUT') {
      try {
        const body = await readJsonBody(req, 64 * 1024);
        const next = mergeDeep(store.siteConfig, body);
        if (Array.isArray(body.ticker)) {
          next.ticker = body.ticker
            .map((t) => String(t || '').trim().toUpperCase())
            .filter(Boolean)
            .slice(0, 12);
        }
        if (next.identidade && typeof next.identidade.logoUrl === 'string') {
          next.identidade.logoUrl =
            sanitizeSafeUrl(next.identidade.logoUrl) || '/assets/emblema.jpg';
        }
        if (next.manifesto && typeof next.manifesto.pdfUrl === 'string') {
          next.manifesto.pdfUrl =
            sanitizeSafeUrl(next.manifesto.pdfUrl) || store.siteConfig.manifesto.pdfUrl;
        }
        if (next.redes) {
          if (typeof next.redes.telegramUrl === 'string') {
            next.redes.telegramUrl =
              sanitizeSafeUrl(next.redes.telegramUrl) || store.siteConfig.redes.telegramUrl;
          }
          if (typeof next.redes.instagramUrl === 'string') {
            next.redes.instagramUrl =
              sanitizeSafeUrl(next.redes.instagramUrl) || store.siteConfig.redes.instagramUrl;
          }
        }
        store.siteConfig = next;
        saveStore(store);
        return sendJson(res, 200, { ok: true, siteConfig: store.siteConfig });
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Configuração inválida.' });
      }
    }
  }

  return sendJson(res, 404, { ok: false, error: 'Rota não encontrada.' });
}

// --- SSR: Páginas de Reportagens (/noticias e /noticias/:slug) ---
const FALLBACK_NEWS_IMAGES = [
  '/assets/news-fallback-1.png',
  '/assets/news-fallback-2.png',
  '/assets/news-fallback-3.png',
];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getPublicOrigin(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'exercitocomuna.discloud.dev')
    .split(',')[0]
    .trim();
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto =
    forwardedProto ||
    (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
  return `${proto}://${host}`;
}

function toAbsoluteUrl(origin, maybeRelative) {
  const val = String(maybeRelative || '').trim();
  if (!val) return `${origin}/assets/emblema.jpg`;
  if (/^https?:\/\//i.test(val)) return val;
  return `${origin}${val.startsWith('/') ? val : `/${val}`}`;
}

function formatDatePtBr(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    }).format(d);
  } catch {
    return '';
  }
}

function formatInlineMarkdown(escapedLine) {
  let out = escapedLine;
  // Links [label](url)
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, rawUrl) => {
    const safe = sanitizeSafeUrl(rawUrl.replace(/&amp;/g, '&'));
    if (!safe) return label;
    const isExternal = /^https?:\/\//i.test(safe);
    return `<a href="${escapeHtml(safe)}"${isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${label}</a>`;
  });
  // Bold **text**
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Italic *text*
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  return out;
}

function renderMarkdownLite(rawText) {
  const text = String(rawText || '').replace(/\r\n?/g, '\n').trim();
  if (!text) return '';

  const lines = text.split('\n');
  const html = [];
  let inList = false;
  let paragraphLines = [];

  function flushParagraph() {
    if (!paragraphLines.length) return;
    const content = paragraphLines.map((l) => formatInlineMarkdown(escapeHtml(l))).join('<br>');
    html.push(`<p>${content}</p>`);
    paragraphLines = [];
  }

  function closeList() {
    if (inList) {
      html.push('</ul>');
      inList = false;
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      closeList();
      continue;
    }

    // Standalone image ![alt](url)
    const imgMatch = line.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
    if (imgMatch) {
      flushParagraph();
      closeList();
      const alt = imgMatch[1].trim();
      const safeSrc = sanitizeSafeUrl(imgMatch[2].trim());
      if (safeSrc) {
        html.push(
          `<figure class="article-inline-figure"><img src="${escapeHtml(safeSrc)}" alt="${escapeHtml(alt || 'Imagem da reportagem')}" loading="lazy">${alt ? `<figcaption>${escapeHtml(alt)}</figcaption>` : ''}</figure>`
        );
      }
      continue;
    }

    if (line.startsWith('### ')) {
      flushParagraph();
      closeList();
      html.push(`<h3>${formatInlineMarkdown(escapeHtml(line.slice(4).trim()))}</h3>`);
      continue;
    }

    if (line.startsWith('## ')) {
      flushParagraph();
      closeList();
      html.push(`<h2>${formatInlineMarkdown(escapeHtml(line.slice(3).trim()))}</h2>`);
      continue;
    }

    if (line.startsWith('> ')) {
      flushParagraph();
      closeList();
      html.push(`<blockquote><p>${formatInlineMarkdown(escapeHtml(line.slice(2).trim()))}</p></blockquote>`);
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      flushParagraph();
      if (!inList) {
        html.push('<ul>');
        inList = true;
      }
      html.push(`<li>${formatInlineMarkdown(escapeHtml(line.replace(/^[-*]\s+/, '').trim()))}</li>`);
      continue;
    }

    closeList();
    paragraphLines.push(line);
  }

  flushParagraph();
  closeList();
  return html.join('\n');
}

function renderSiteHeaderHtml() {
  const redes = store.siteConfig.redes || {};
  const tg = sanitizeSafeUrl(redes.telegramUrl) || 'https://t.me/exercitocomuna';
  const ig = sanitizeSafeUrl(redes.instagramUrl) || 'https://www.instagram.com/exercitocomuna/';
  return `
    <header class="site-header" id="topo">
      <div class="container header-inner">
        <a href="/" class="brand">EXÉRCITO COMUNA</a>
        <nav class="nav-desktop" aria-label="Navegação principal">
          <a href="/#manifesto" class="nav-link">Manifesto</a>
          <a href="/noticias" class="nav-link" aria-current="page">Notícias</a>
          <a href="/#enquete" class="nav-link">Enquete</a>
          <a href="/#apoiar" class="nav-link">Apoiar</a>
          <a href="${escapeHtml(tg)}" target="_blank" rel="noopener noreferrer" class="icon-link" aria-label="Telegram do Exército Comuna">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>
          </a>
          <a href="${escapeHtml(ig)}" target="_blank" rel="noopener noreferrer" class="icon-link" aria-label="Instagram do Exército Comuna">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/></svg>
          </a>
          <a href="/#alistar" class="btn-header">ALISTAR-SE</a>
        </nav>
        <button id="menu-toggle" class="menu-toggle" type="button" aria-label="Abrir menu" aria-expanded="false" aria-controls="mobile-menu">
          <svg class="icon-menu" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="18" y2="18"/></svg>
          <svg class="icon-close" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
        </button>
      </div>
      <div id="mobile-menu" class="mobile-menu" hidden>
        <div class="container mobile-menu-inner">
          <a href="/#manifesto" class="mobile-nav-link">Manifesto</a>
          <a href="/noticias" class="mobile-nav-link">Notícias</a>
          <a href="/#enquete" class="mobile-nav-link">Enquete</a>
          <a href="/#apoiar" class="mobile-nav-link">Apoiar</a>
          <div class="mobile-socials">
            <a href="${escapeHtml(tg)}" target="_blank" rel="noopener noreferrer" class="mobile-social-link">Telegram</a>
            <a href="${escapeHtml(ig)}" target="_blank" rel="noopener noreferrer" class="mobile-social-link">Instagram</a>
          </div>
          <a href="/#alistar" class="btn-primary mobile-cta">ALISTAR-SE</a>
        </div>
      </div>
    </header>
  `;
}

function renderSiteFooterHtml() {
  const redes = store.siteConfig.redes || {};
  const tg = sanitizeSafeUrl(redes.telegramUrl) || 'https://t.me/exercitocomuna';
  const ig = sanitizeSafeUrl(redes.instagramUrl) || 'https://www.instagram.com/exercitocomuna/';
  return `
    <footer class="site-footer">
      <div class="container footer-inner">
        <div>
          <p class="footer-brand">EXÉRCITO COMUNA</p>
          <p class="footer-sub">Movimento autônomo dos trabalhadores de plataformas digitais.</p>
        </div>
        <div class="footer-right">
          <a href="${escapeHtml(tg)}" target="_blank" rel="noopener noreferrer">Telegram: @exercitocomuna</a>
          <a href="${escapeHtml(ig)}" target="_blank" rel="noopener noreferrer">Instagram: @exercitocomuna</a>
          <p class="footer-copy">© 2026 Exército Comuna — Todos os direitos reservados aos trabalhadores.</p>
        </div>
      </div>
    </footer>
  `;
}

function renderHtmlShell({ title, description, canonicalUrl, ogImage, ogType = 'website', bodyHtml }) {
  const logoUrl = store.siteConfig?.identidade?.logoUrl || '/assets/emblema.jpg';
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <link rel="icon" type="image/png" href="${escapeHtml(logoUrl)}">
  <meta property="og:site_name" content="Exército Comuna">
  <meta property="og:locale" content="pt_BR">
  <meta property="og:type" content="${escapeHtml(ogType)}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:image" content="${escapeHtml(ogImage)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(ogImage)}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Anton&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/article.css">
</head>
<body>
  <a class="skip-link" href="#conteudo-principal">Ir para o conteúdo principal</a>
  ${renderSiteHeaderHtml()}
  <main id="conteudo-principal" class="article-main">
    ${bodyHtml}
  </main>
  ${renderSiteFooterHtml()}
  <script src="/article.js" defer></script>
</body>
</html>`;
}

function renderArticlePageHtml(req, item, isDraftPreview = false) {
  const origin = getPublicOrigin(req);
  const canonicalUrl = `${origin}/noticias/${encodeURIComponent(item.slug)}`;
  const coverSrc = item.imagem && item.imagem.trim() ? item.imagem.trim() : FALLBACK_NEWS_IMAGES[0];
  const ogImage = toAbsoluteUrl(origin, coverSrc);
  const description = item.subtitulo || item.resumo || 'Reportagem autoral do Exército Comuna.';
  const dateLabel = formatDatePtBr(item.publicadaEm);
  const bodySource = item.conteudo && item.conteudo.trim() ? item.conteudo : item.resumo;
  const articleBodyHtml = renderMarkdownLite(bodySource);
  const hasAnalysis = Boolean(item.analiseEditorial && item.analiseEditorial.trim());
  const analysisHtml = hasAnalysis
    ? `
      <section class="article-analysis" aria-labelledby="analise-editorial-heading">
        <p class="article-analysis-eyebrow">Análise editorial · Opinião separada dos dados</p>
        <h2 id="analise-editorial-heading" class="article-analysis-title">Leitura política do movimento</h2>
        <div class="article-body">
          ${renderMarkdownLite(item.analiseEditorial)}
        </div>
      </section>
    `
    : '';

  const fontes = Array.isArray(item.fontes) ? item.fontes.filter((f) => f && f.titulo) : [];
  const sourcesHtml = fontes.length
    ? `
      <section class="article-sources" aria-labelledby="fontes-citadas-heading">
        <h2 id="fontes-citadas-heading" class="article-sources-title">Fontes citadas</h2>
        <ul class="article-sources-list">
          ${fontes
            .map((f) =>
              f.url
                ? `<li><a href="${escapeHtml(f.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(f.titulo)} <span aria-hidden="true">↗</span></a></li>`
                : `<li>${escapeHtml(f.titulo)}</li>`
            )
            .join('')}
        </ul>
      </section>
    `
    : '';

  const approvedComments = (store.comentarios || [])
    .filter((c) => c.noticiaId === item.id && c.status === 'aprovado')
    .sort((a, b) => new Date(b.criadoEm || 0) - new Date(a.criadoEm || 0));

  const commentsCountLabel =
    approvedComments.length === 0
      ? 'Nenhum comentário publicado ainda'
      : approvedComments.length === 1
      ? '1 comentário aprovado'
      : `${approvedComments.length} comentários aprovados`;

  const commentsListHtml = approvedComments.length
    ? approvedComments
        .map((c) => {
          const cDate = formatDatePtBr(c.criadoEm);
          return `
            <article class="comment-card">
              <div class="comment-card-head">
                <span class="comment-author">${escapeHtml(c.nome)}${c.cidade ? ` <span class="comment-city">· ${escapeHtml(c.cidade)}</span>` : ''}</span>
                ${cDate ? `<time class="comment-date" datetime="${escapeHtml(c.criadoEm || '')}">${escapeHtml(cDate)}</time>` : ''}
              </div>
              <p class="comment-body">${escapeHtml(c.mensagem)}</p>
            </article>
          `;
        })
        .join('')
    : '<div class="comments-empty">Seja o primeiro da comunidade a comentar esta reportagem.</div>';

  const commentsSectionHtml = !isDraftPreview
    ? `
      <section id="comentarios" class="article-comments" aria-labelledby="comentarios-heading">
        <div class="comments-head">
          <h2 id="comentarios-heading" class="comments-title">Comentários da comunidade</h2>
          <p class="comments-count">${escapeHtml(commentsCountLabel)}</p>
        </div>

        <div id="comments-list" class="comments-list">
          ${commentsListHtml}
        </div>

        <div class="comment-form-box">
          <p class="comment-form-title">Deixe seu comentário</p>
          <p class="comment-form-note">Os comentários enviados passam pela moderação e são publicados neste espaço assim que aprovados.</p>
          <form id="comment-form" class="comment-form" data-slug="${escapeHtml(item.slug)}" novalidate>
            <input id="comment-website" class="comment-hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
            <div class="comment-form-row">
              <div class="comment-field">
                <label for="comment-nome">Nome ou apelido *</label>
                <input id="comment-nome" class="comment-input" type="text" required minlength="2" maxlength="80" placeholder="Como você quer aparecer">
              </div>
              <div class="comment-field">
                <label for="comment-cidade">Cidade / Bairro (opcional)</label>
                <input id="comment-cidade" class="comment-input" type="text" maxlength="80" placeholder="Ex.: São Paulo — SP">
              </div>
            </div>
            <div class="comment-field">
              <label for="comment-mensagem">Seu comentário *</label>
              <textarea id="comment-mensagem" class="comment-textarea" required minlength="5" maxlength="1500" placeholder="Compartilhe seu relato, opinião ou contribuição sobre esta pauta..."></textarea>
            </div>
            <div class="comment-form-actions">
              <span id="comment-char-count" class="comment-char-count">0/1500</span>
              <button id="comment-submit-btn" class="share-btn is-primary" type="submit">ENVIAR COMENTÁRIO</button>
            </div>
            <p id="comment-feedback" class="comment-feedback" role="status" aria-live="polite"></p>
          </form>
        </div>
      </section>
    `
    : '';

  const shareText = `${item.titulo} — Exército Comuna`;
  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${canonicalUrl}`)}`;
  const telegramHref = `https://t.me/share/url?url=${encodeURIComponent(canonicalUrl)}&text=${encodeURIComponent(shareText)}`;

  const bodyHtml = `
    <article class="article-shell">
      <nav class="article-breadcrumb" aria-label="Navegação estrutural">
        <a href="/noticias">← Todas as notícias</a>
        <span aria-hidden="true">/</span>
        <a href="/">Página inicial</a>
      </nav>

      ${isDraftPreview ? '<div class="draft-banner" role="status">Rascunho — pré-visualização visível apenas para administradores autenticados.</div>' : ''}

      <header class="article-header">
        <div class="article-kicker-row">
          <span class="article-badge">${escapeHtml(item.categoria || 'Reportagem')}</span>
          ${dateLabel ? `<time class="article-date" datetime="${escapeHtml(item.publicadaEm || '')}">${escapeHtml(dateLabel)}</time>` : ''}
        </div>
        <h1 class="article-headline">${escapeHtml(item.titulo)}</h1>
        ${item.subtitulo ? `<p class="article-subtitle">${escapeHtml(item.subtitulo)}</p>` : ''}
        <div class="article-meta">
          <span>Autoria: <span class="article-author">${escapeHtml(item.autor || 'Redação Exército Comuna')}</span></span>
        </div>
      </header>

      <div class="linha-tracejada" aria-hidden="true"></div>

      <figure class="article-cover">
        <img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(item.titulo)}">
      </figure>

      <section aria-label="Dados e fatos apurados">
        ${hasAnalysis ? '<p class="article-section-label">Fatos e dados apurados</p>' : ''}
        <div class="article-body">
          ${articleBodyHtml}
        </div>
      </section>

      ${analysisHtml}
      ${sourcesHtml}

      <section class="article-share" aria-label="Compartilhar reportagem">
        <p class="article-share-title">Compartilhar esta reportagem</p>
        <div class="article-share-actions">
          <a class="share-btn is-primary" href="${escapeHtml(whatsappHref)}" target="_blank" rel="noopener noreferrer">WhatsApp ↗</a>
          <a class="share-btn" href="${escapeHtml(telegramHref)}" target="_blank" rel="noopener noreferrer">Telegram ↗</a>
          <button type="button" id="btn-copy-article-link" class="share-btn" data-url="${escapeHtml(canonicalUrl)}">Copiar link</button>
        </div>
        <p id="share-feedback" class="share-feedback" role="status" aria-live="polite"></p>
      </section>

      ${commentsSectionHtml}
    </article>
  `;

  return renderHtmlShell({
    title: `${item.titulo} — Exército Comuna`,
    description,
    canonicalUrl,
    ogImage,
    ogType: 'article',
    bodyHtml,
  });
}

function renderNoticiasArchiveHtml(req, items) {
  const origin = getPublicOrigin(req);
  const canonicalUrl = `${origin}/noticias`;
  const logoUrl = store.siteConfig?.identidade?.logoUrl || '/assets/emblema.jpg';
  const ogImage = toAbsoluteUrl(origin, logoUrl);

  const categories = Array.from(
    new Set(
      items
        .map((n) => (n.tipo === 'externa' ? 'Link externo' : n.categoria || 'Reportagem'))
        .filter(Boolean)
    )
  );

  const filterBar =
    categories.length > 1
      ? `
        <div class="archive-filters" role="group" aria-label="Filtrar por editoria">
          <button type="button" class="archive-filter-btn is-active" data-archive-filter="todas">Todas (${items.length})</button>
          ${categories
            .map(
              (cat) =>
                `<button type="button" class="archive-filter-btn" data-archive-filter="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`
            )
            .join('')}
        </div>
      `
      : '';

  const cardsHtml = items.length
    ? `
      <div class="archive-grid">
        ${items
          .map((item, idx) => {
            const isAutoral = item.tipo !== 'externa';
            const href = isAutoral
              ? `/noticias/${encodeURIComponent(item.slug)}`
              : sanitizeSafeUrl(item.link) || '#';
            const externalAttrs = isAutoral ? '' : ' target="_blank" rel="noopener noreferrer"';
            const badge = isAutoral ? item.categoria || 'Reportagem' : 'Link externo';
            const imgSrc =
              item.imagem && item.imagem.trim()
                ? item.imagem.trim()
                : FALLBACK_NEWS_IMAGES[idx % FALLBACK_NEWS_IMAGES.length];
            const dateLabel = formatDatePtBr(item.publicadaEm);
            return `
              <article class="archive-card" data-archive-category="${escapeHtml(badge)}">
                <a class="archive-card-media" href="${escapeHtml(href)}"${externalAttrs}>
                  <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(item.titulo)}" loading="lazy">
                </a>
                <div class="archive-card-body">
                  <div class="archive-card-meta">
                    <span class="article-badge">${escapeHtml(badge)}</span>
                    ${dateLabel ? `<span>${escapeHtml(dateLabel)}</span>` : ''}
                  </div>
                  <h2 class="archive-card-title">
                    <a href="${escapeHtml(href)}"${externalAttrs}>${escapeHtml(item.titulo)}</a>
                  </h2>
                  <p class="archive-card-summary">${escapeHtml(item.subtitulo || item.resumo)}</p>
                  <div class="archive-card-footer">
                    <a class="news-link" href="${escapeHtml(href)}"${externalAttrs}>${isAutoral ? 'Ler reportagem <span aria-hidden="true">→</span>' : 'Ler mais <span aria-hidden="true">↗</span>'}</a>
                  </div>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `
    : '<div class="archive-empty">Nenhuma notícia ou reportagem publicada ainda.</div>';

  const bodyHtml = `
    <section class="container">
      <nav class="article-breadcrumb" aria-label="Navegação estrutural">
        <a href="/">← Voltar para a página inicial</a>
      </nav>
      <header class="archive-header">
        <p class="eyebrow">IMPRENSA DO MOVIMENTO</p>
        <h1 class="article-headline">NOTÍCIAS & REPORTAGENS</h1>
        <p class="article-subtitle">Reportagens autorais, notas oficiais e publicações sobre a luta dos trabalhadores de plataformas digitais.</p>
      </header>
      ${filterBar}
      ${cardsHtml}
    </section>
  `;

  return renderHtmlShell({
    title: 'Notícias & Reportagens — Exército Comuna',
    description: 'Reportagens autorais, notas oficiais e cobertura da luta dos trabalhadores de plataformas digitais.',
    canonicalUrl,
    ogImage,
    ogType: 'website',
    bodyHtml,
  });
}

function renderNotFoundArticleHtml(req) {
  const origin = getPublicOrigin(req);
  const logoUrl = store.siteConfig?.identidade?.logoUrl || '/assets/emblema.jpg';
  const bodyHtml = `
    <section class="article-shell">
      <div class="not-found-box">
        <p class="eyebrow">404</p>
        <h1 class="article-headline">REPORTAGEM NÃO ENCONTRADA</h1>
        <p class="article-subtitle">O endereço solicitado não existe ou a publicação ainda não está disponível.</p>
        <div class="article-share-actions">
          <a class="share-btn is-primary" href="/noticias">Ver todas as notícias</a>
          <a class="share-btn" href="/">Voltar ao início</a>
        </div>
      </div>
    </section>
  `;
  return renderHtmlShell({
    title: 'Reportagem não encontrada — Exército Comuna',
    description: 'A reportagem solicitada não foi encontrada.',
    canonicalUrl: `${origin}/noticias`,
    ogImage: toAbsoluteUrl(origin, logoUrl),
    ogType: 'website',
    bodyHtml,
  });
}

function sendHtml(req, res, statusCode, html) {
  const body = Buffer.from(html, 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': body.length,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Cache-Control': 'no-cache',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/health' || url.pathname.startsWith('/api/')) {
    handleApi(req, res, url);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Método não permitido.');
    return;
  }

  // SSR: Arquivo de notícias (/noticias)
  if (url.pathname === '/noticias' || url.pathname === '/noticias/') {
    const published = store.noticias
      .filter((n) => n.status !== 'rascunho')
      .sort((a, b) => new Date(b.publicadaEm || 0) - new Date(a.publicadaEm || 0));
    sendHtml(req, res, 200, renderNoticiasArchiveHtml(req, published));
    return;
  }

  // SSR: Página individual da reportagem autoral (/noticias/:slug)
  if (url.pathname.startsWith('/noticias/')) {
    const rawSlug = url.pathname.slice('/noticias/'.length).replace(/\/+$/, '');
    let slug = '';
    try {
      slug = decodeURIComponent(rawSlug).trim();
    } catch {
      slug = '';
    }
    const item = store.noticias.find((n) => n.slug === slug);
    if (!item) {
      sendHtml(req, res, 404, renderNotFoundArticleHtml(req));
      return;
    }
    if (item.tipo === 'externa') {
      if (item.link) {
        res.writeHead(302, { Location: item.link });
        res.end();
        return;
      }
      sendHtml(req, res, 404, renderNotFoundArticleHtml(req));
      return;
    }
    const isDraft = item.status === 'rascunho';
    if (isDraft && !getSessionUser(req)) {
      sendHtml(req, res, 404, renderNotFoundArticleHtml(req));
      return;
    }
    sendHtml(req, res, 200, renderArticlePageHtml(req, item, isDraft));
    return;
  }

  serveStaticFile(req, res, url.pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`Exército Comuna rodando em http://${HOST}:${PORT}`);
});
