'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOADS_DIR = path.join(PUBLIC_DIR, 'uploads');
const DATA_DIR = path.join(__dirname, 'data');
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
      noticias: Array.isArray(parsed.noticias)
        ? parsed.noticias.map((n) => ({
            id: n.id || crypto.randomUUID(),
            titulo: n.titulo || '',
            resumo: n.resumo || '',
            imagem: n.imagem || '',
            link: n.link || '',
            status: n.status || 'publicada',
            publicadaEm: n.publicadaEm || new Date().toISOString(),
          }))
        : [],
      enquete: parsed.enquete || defaults.enquete,
      enquetesHistorico: Array.isArray(parsed.enquetesHistorico) ? parsed.enquetesHistorico : [],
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

  return {
    ok: true,
    stats: {
      totalAlistamentos: store.alistamentos.length,
      alistamentosUltimos7Dias: recentAlistamentos,
      noticiasPublicadas: publicadas,
      noticiasRascunho: rascunhos,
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
  };
}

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

    // Backup JSON download
    if (pathname === '/api/admin/backup' && req.method === 'GET') {
      const safeExport = {
        exportedAt: new Date().toISOString(),
        siteConfig: store.siteConfig,
        adminUsers: store.adminUsers,
        alistamentos: store.alistamentos,
        noticias: store.noticias,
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
        const body = await readJsonBody(req, 64 * 1024);
        const titulo = typeof body.titulo === 'string' ? body.titulo.trim() : '';
        const resumo = typeof body.resumo === 'string' ? body.resumo.trim() : '';
        const imagem = sanitizeSafeUrl(typeof body.imagem === 'string' ? body.imagem : '');
        const link = sanitizeSafeUrl(typeof body.link === 'string' ? body.link : '');
        const status = body.status === 'rascunho' ? 'rascunho' : 'publicada';
        const publicadaEm =
          typeof body.publicadaEm === 'string' && body.publicadaEm.trim()
            ? new Date(body.publicadaEm).toISOString()
            : new Date().toISOString();

        if (!titulo || !resumo) {
          return sendJson(res, 400, { ok: false, error: 'Título e resumo são obrigatórios.' });
        }

        const item = {
          id: crypto.randomUUID(),
          titulo,
          resumo,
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
          const body = await readJsonBody(req, 64 * 1024);
          const item = store.noticias[idx];
          if (typeof body.titulo === 'string' && body.titulo.trim()) item.titulo = body.titulo.trim();
          if (typeof body.resumo === 'string' && body.resumo.trim()) item.resumo = body.resumo.trim();
          if (typeof body.imagem === 'string') item.imagem = sanitizeSafeUrl(body.imagem);
          if (typeof body.link === 'string') item.link = sanitizeSafeUrl(body.link);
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

  serveStaticFile(req, res, url.pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`Exército Comuna rodando em http://${HOST}:${PORT}`);
});
