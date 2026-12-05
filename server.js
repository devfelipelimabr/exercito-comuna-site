'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'comuna2026';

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

function createDefaultStore() {
  return {
    alistamentos: [],
    noticias: [],
    enquete: {
      id: 'assembleia-prioridade-2026',
      ativa: true,
      pergunta: 'Qual pauta deve ser prioridade na próxima assembleia?',
      opcoes: [
        { id: 'salario', texto: 'Salário e emprego', votos: 0 },
        { id: 'moradia', texto: 'Moradia', votos: 0 },
        { id: 'saude', texto: 'Saúde pública', votos: 0 },
        { id: 'educacao', texto: 'Educação', votos: 0 },
      ],
      votantes: {},
    },
  };
}

function loadStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_PATH)) {
      const initial = createDefaultStore();
      saveStore(initial);
      return initial;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.alistamentos)) parsed.alistamentos = [];
    if (!Array.isArray(parsed.noticias)) parsed.noticias = [];
    if (!parsed.enquete) parsed.enquete = createDefaultStore().enquete;
    if (!parsed.enquete.votantes || typeof parsed.enquete.votantes !== 'object') {
      parsed.enquete.votantes = {};
    }
    return parsed;
  } catch (err) {
    console.error('Erro ao carregar dados, usando padrão:', err.message);
    return createDefaultStore();
  }
}

function saveStore(data) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

let store = loadStore();

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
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

function checkAdminAuth(req) {
  const provided = req.headers['x-admin-password'] || '';
  if (typeof provided !== 'string' || provided.length === 0) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(ADMIN_PASSWORD);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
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
    const isAsset = decoded.startsWith('/assets/');
    const headers = {
      'Content-Type': contentType,
      'Content-Length': stats.size,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': isAsset ? 'public, max-age=86400' : 'no-cache',
    };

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

  if (pathname === '/health' && req.method === 'GET') {
    return sendJson(res, 200, { status: 'ok', service: 'exercito-comuna-site' });
  }

  // Enlistment count
  if (pathname === '/api/alistamentos/count' && req.method === 'GET') {
    return sendJson(res, 200, { count: store.alistamentos.length });
  }

  // Enlistment submission
  if (pathname === '/api/alistamentos' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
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

  // Live poll read
  if (pathname === '/api/enquete' && req.method === 'GET') {
    const voterKey = (searchParams.get('votante') || '').trim();
    return sendJson(res, 200, buildPublicPoll(voterKey));
  }

  // Live poll vote
  if (pathname === '/api/enquete/votar' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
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

  // News list
  if (pathname === '/api/noticias' && req.method === 'GET') {
    const sorted = [...store.noticias].sort(
      (a, b) => new Date(b.publicadaEm || 0) - new Date(a.publicadaEm || 0)
    );
    return sendJson(res, 200, { noticias: sorted });
  }

  // Admin API routes
  if (pathname.startsWith('/api/admin/')) {
    if (!checkAdminAuth(req)) {
      return sendJson(res, 401, { ok: false, error: 'Senha de administração inválida.' });
    }

    if (pathname === '/api/admin/overview' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        alistamentos: store.alistamentos,
        noticias: store.noticias,
        enquete: store.enquete,
      });
    }

    if (pathname === '/api/admin/noticias' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const titulo = typeof body.titulo === 'string' ? body.titulo.trim() : '';
        const resumo = typeof body.resumo === 'string' ? body.resumo.trim() : '';
        const imagem = typeof body.imagem === 'string' ? body.imagem.trim() : '';
        const link = typeof body.link === 'string' ? body.link.trim() : '';
        const publicadaEm =
          typeof body.publicadaEm === 'string' && body.publicadaEm.trim()
            ? body.publicadaEm.trim()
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
          publicadaEm,
        };
        store.noticias.unshift(item);
        saveStore(store);
        return sendJson(res, 201, { ok: true, noticia: item });
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Dados inválidos.' });
      }
    }

    if (pathname.startsWith('/api/admin/noticias/') && req.method === 'DELETE') {
      const id = pathname.replace('/api/admin/noticias/', '').trim();
      const before = store.noticias.length;
      store.noticias = store.noticias.filter((n) => n.id !== id);
      if (store.noticias.length === before) {
        return sendJson(res, 404, { ok: false, error: 'Notícia não encontrada.' });
      }
      saveStore(store);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/admin/enquete' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const ativa = body.ativa !== false;
        const pergunta = typeof body.pergunta === 'string' ? body.pergunta.trim() : '';
        const opcoesRaw = Array.isArray(body.opcoes) ? body.opcoes : [];
        const opcoes = opcoesRaw
          .map((txt, idx) => ({
            id: `opt-${idx + 1}`,
            texto: String(txt || '').trim(),
            votos: 0,
          }))
          .filter((o) => o.texto.length > 0);

        if (ativa && (!pergunta || opcoes.length < 2)) {
          return sendJson(res, 400, {
            ok: false,
            error: 'Informe a pergunta e pelo menos 2 opções.',
          });
        }

        store.enquete = {
          id: `enquete-${Date.now()}`,
          ativa,
          pergunta,
          opcoes,
          votantes: {},
        };
        saveStore(store);
        return sendJson(res, 200, { ok: true, enquete: store.enquete });
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Dados inválidos para enquete.' });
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
