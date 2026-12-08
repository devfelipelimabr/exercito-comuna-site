'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const API_V1_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
};

function hashApiToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function generateApiToken() {
  const token = `ec_live_${crypto.randomBytes(24).toString('hex')}`;
  const prefixo = token.slice(0, 16);
  const tokenHash = hashApiToken(token);
  return { token, prefixo, tokenHash };
}

function sanitizeApiKey(key) {
  if (!key || typeof key !== 'object') return null;
  return {
    id: key.id,
    nome: key.nome,
    prefixo: key.prefixo,
    ownerEmail: key.ownerEmail,
    criadoEm: key.criadoEm,
    ultimoUsoEm: key.ultimoUsoEm || null,
  };
}

function normalizeApiKeys(rawKeys, defaultOwnerEmail) {
  if (!Array.isArray(rawKeys)) return [];
  return rawKeys
    .filter(
      (k) =>
        k &&
        typeof k === 'object' &&
        typeof k.tokenHash === 'string' &&
        /^[a-f0-9]{64}$/i.test(k.tokenHash.trim())
    )
    .map((k) => ({
      id: k.id || crypto.randomUUID(),
      nome: String(k.nome || 'Chave de API').trim().slice(0, 80) || 'Chave de API',
      prefixo: String(k.prefixo || '').trim().slice(0, 32),
      tokenHash: String(k.tokenHash).trim().toLowerCase(),
      ownerEmail: String(k.ownerEmail || defaultOwnerEmail).trim().toLowerCase(),
      criadoEm: k.criadoEm || new Date().toISOString(),
      ultimoUsoEm: k.ultimoUsoEm || null,
    }));
}

function safeDecodeParam(raw) {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return null;
  }
}

function sendV1Json(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...API_V1_CORS_HEADERS,
    ...extraHeaders,
  });
  res.end(body);
}

function serializePoll(poll) {
  if (!poll) return null;
  const opcoes = Array.isArray(poll.opcoes) ? poll.opcoes : [];
  const totalVotos = opcoes.reduce((acc, opt) => acc + (Number(opt.votos) || 0), 0);
  return {
    id: poll.id,
    ativa: Boolean(poll.ativa),
    pergunta: poll.pergunta,
    criadaEm: poll.criadaEm || null,
    totalVotos,
    opcoes: opcoes.map((o) => ({
      id: o.id,
      texto: o.texto,
      votos: Number(o.votos) || 0,
    })),
  };
}

function buildOpenApiSpec(origin) {
  const errorResponse = {
    description: 'Erro na requisição',
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/ErrorResponse' },
      },
    },
  };
  const unauthorizedResponse = {
    description: 'Chave de API ausente, inválida ou revogada',
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/ErrorResponse' },
      },
    },
  };

  return {
    openapi: '3.0.3',
    info: {
      title: 'Exército Comuna — Portal REST API',
      version: '1.0.0',
      description:
        'API REST autenticada por Bearer API Key (`Authorization: Bearer ec_live_...`) para gerenciar notícias, comentários, alistamentos, enquete, configurações e uploads do portal Exército Comuna.',
    },
    servers: [{ url: origin, description: 'Servidor atual' }],
    security: [{ bearerAuth: [] }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'API Key (ec_live_...)',
          description: 'Chave gerada no Painel Admin em Segurança & Backup.',
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          properties: {
            ok: { type: 'boolean', example: false },
            error: { type: 'string' },
          },
          required: ['ok', 'error'],
        },
        Fonte: {
          type: 'object',
          properties: {
            titulo: { type: 'string' },
            url: { type: 'string' },
          },
          required: ['titulo'],
        },
        NoticiaInput: {
          type: 'object',
          properties: {
            tipo: { type: 'string', enum: ['autoral', 'externa'], default: 'autoral' },
            titulo: { type: 'string' },
            subtitulo: { type: 'string' },
            categoria: { type: 'string', default: 'Reportagem' },
            autor: { type: 'string', default: 'Redação Exército Comuna' },
            slug: { type: 'string' },
            resumo: { type: 'string' },
            conteudo: { type: 'string' },
            analiseEditorial: { type: 'string' },
            fontes: { type: 'array', items: { $ref: '#/components/schemas/Fonte' } },
            imagem: { type: 'string' },
            link: { type: 'string' },
            status: { type: 'string', enum: ['publicada', 'rascunho'], default: 'publicada' },
            publicadaEm: { type: 'string', format: 'date-time' },
          },
          required: ['titulo', 'resumo'],
        },
        AlistamentoInput: {
          type: 'object',
          properties: {
            email: { type: 'string', format: 'email' },
            whatsapp: { type: 'string' },
            status: {
              type: 'string',
              enum: ['novo', 'contatado', 'nucleo', 'arquivado'],
              default: 'novo',
            },
            nucleo: { type: 'string' },
            notas: { type: 'string' },
          },
          required: ['email', 'whatsapp'],
        },
        EnqueteInput: {
          type: 'object',
          properties: {
            pergunta: { type: 'string' },
            ativa: { type: 'boolean', default: true },
            opcoes: {
              type: 'array',
              minItems: 2,
              maxItems: 10,
              items: { type: 'string' },
            },
          },
          required: ['pergunta', 'opcoes'],
        },
      },
    },
    paths: {
      '/api/v1/openapi.json': {
        get: {
          summary: 'Especificação OpenAPI 3.0.3 da API v1',
          security: [],
          responses: {
            '200': { description: 'Documento OpenAPI JSON' },
          },
        },
      },
      '/api/v1/me': {
        get: {
          summary: 'Identidade do administrador e chave de API autenticados',
          responses: {
            '200': { description: 'Dados do usuário e da chave' },
            '401': unauthorizedResponse,
          },
        },
      },
      '/api/v1/stats': {
        get: {
          summary: 'Estatísticas gerais do portal',
          responses: {
            '200': { description: 'Resumo de estatísticas' },
            '401': unauthorizedResponse,
          },
        },
      },
      '/api/v1/noticias': {
        get: {
          summary: 'Listar notícias e reportagens',
          parameters: [
            {
              name: 'status',
              in: 'query',
              schema: { type: 'string', enum: ['publicada', 'rascunho'] },
            },
            {
              name: 'tipo',
              in: 'query',
              schema: { type: 'string', enum: ['autoral', 'externa'] },
            },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } },
            { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0 } },
          ],
          responses: {
            '200': { description: 'Lista paginada de notícias' },
            '401': unauthorizedResponse,
          },
        },
        post: {
          summary: 'Criar nova notícia ou reportagem',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/NoticiaInput' },
              },
            },
          },
          responses: {
            '201': { description: 'Notícia criada' },
            '400': errorResponse,
            '401': unauthorizedResponse,
          },
        },
      },
      '/api/v1/noticias/{idOrSlug}': {
        get: {
          summary: 'Buscar uma notícia por ID ou slug',
          parameters: [
            { name: 'idOrSlug', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'Notícia encontrada' },
            '401': unauthorizedResponse,
            '404': errorResponse,
          },
        },
      },
      '/api/v1/noticias/{id}': {
        put: {
          summary: 'Atualizar uma notícia por ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/NoticiaInput' },
              },
            },
          },
          responses: {
            '200': { description: 'Notícia atualizada' },
            '400': errorResponse,
            '401': unauthorizedResponse,
            '404': errorResponse,
          },
        },
        patch: {
          summary: 'Atualizar parcialmente uma notícia por ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/NoticiaInput' },
              },
            },
          },
          responses: {
            '200': { description: 'Notícia atualizada' },
            '400': errorResponse,
            '401': unauthorizedResponse,
            '404': errorResponse,
          },
        },
        delete: {
          summary: 'Excluir uma notícia por ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Notícia excluída' },
            '401': unauthorizedResponse,
            '404': errorResponse,
          },
        },
      },
      '/api/v1/comentarios': {
        get: {
          summary: 'Listar comentários da comunidade',
          parameters: [
            {
              name: 'status',
              in: 'query',
              schema: { type: 'string', enum: ['pendente', 'aprovado', 'rejeitado'] },
            },
          ],
          responses: {
            '200': { description: 'Lista de comentários' },
            '401': unauthorizedResponse,
          },
        },
      },
      '/api/v1/comentarios/{id}': {
        patch: {
          summary: 'Moderar status de um comentário',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', enum: ['pendente', 'aprovado', 'rejeitado'] },
                  },
                  required: ['status'],
                },
              },
            },
          },
          responses: {
            '200': { description: 'Comentário atualizado' },
            '400': errorResponse,
            '401': unauthorizedResponse,
            '404': errorResponse,
          },
        },
        delete: {
          summary: 'Excluir um comentário',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Comentário excluído' },
            '401': unauthorizedResponse,
            '404': errorResponse,
          },
        },
      },
      '/api/v1/alistamentos': {
        get: {
          summary: 'Listar alistamentos',
          parameters: [
            {
              name: 'status',
              in: 'query',
              schema: { type: 'string', enum: ['novo', 'contatado', 'nucleo', 'arquivado'] },
            },
          ],
          responses: {
            '200': { description: 'Lista de alistamentos' },
            '401': unauthorizedResponse,
          },
        },
        post: {
          summary: 'Criar novo alistamento',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/AlistamentoInput' },
              },
            },
          },
          responses: {
            '201': { description: 'Alistamento criado' },
            '400': errorResponse,
            '401': unauthorizedResponse,
            '409': errorResponse,
          },
        },
      },
      '/api/v1/alistamentos/{id}': {
        patch: {
          summary: 'Atualizar um alistamento por ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', enum: ['novo', 'contatado', 'nucleo', 'arquivado'] },
                    nucleo: { type: 'string' },
                    notas: { type: 'string' },
                    whatsapp: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Alistamento atualizado' },
            '400': errorResponse,
            '401': unauthorizedResponse,
            '404': errorResponse,
          },
        },
        delete: {
          summary: 'Excluir um alistamento por ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Alistamento excluído' },
            '401': unauthorizedResponse,
            '404': errorResponse,
          },
        },
      },
      '/api/v1/enquete': {
        get: {
          summary: 'Consultar enquete atual e histórico',
          responses: {
            '200': { description: 'Dados da enquete atual e histórico' },
            '401': unauthorizedResponse,
          },
        },
        post: {
          summary: 'Criar nova enquete (arquiva a anterior)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/EnqueteInput' },
              },
            },
          },
          responses: {
            '201': { description: 'Nova enquete criada' },
            '400': errorResponse,
            '401': unauthorizedResponse,
          },
        },
        patch: {
          summary: 'Ativar ou pausar a enquete atual',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { ativa: { type: 'boolean' } },
                  required: ['ativa'],
                },
              },
            },
          },
          responses: {
            '200': { description: 'Status da enquete atualizado' },
            '400': errorResponse,
            '401': unauthorizedResponse,
          },
        },
      },
      '/api/v1/config': {
        get: {
          summary: 'Obter configurações do portal',
          responses: {
            '200': { description: 'Configuração atual do site' },
            '401': unauthorizedResponse,
          },
        },
        put: {
          summary: 'Atualizar configurações do portal',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { type: 'object' },
              },
            },
          },
          responses: {
            '200': { description: 'Configuração atualizada' },
            '400': errorResponse,
            '401': unauthorizedResponse,
          },
        },
      },
      '/api/v1/upload': {
        post: {
          summary: 'Enviar imagem (PNG, JPG, WEBP) ou PDF em base64 data URL (até 4 MB)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    dataUrl: {
                      type: 'string',
                      example: 'data:image/png;base64,iVBORw0KGgo...',
                    },
                  },
                  required: ['dataUrl'],
                },
              },
            },
          },
          responses: {
            '201': { description: 'Arquivo salvo e URL retornada' },
            '400': errorResponse,
            '401': unauthorizedResponse,
            '413': errorResponse,
          },
        },
      },
    },
  };
}

function createApiV1Handler(deps) {
  const {
    getStore,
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
  } = deps;

  function authenticateApiV1(req) {
    const authHeader =
      typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) return null;
    const token = match[1].trim();
    if (!token || token.length < 16 || token.length > 256) return null;

    const store = getStore();
    const keys = Array.isArray(store.apiKeys) ? store.apiKeys : [];
    if (!keys.length) return null;

    const candidateBuf = Buffer.from(hashApiToken(token), 'hex');
    let matchedKey = null;
    for (const key of keys) {
      if (!key || typeof key.tokenHash !== 'string' || key.tokenHash.length !== 64) continue;
      const storedBuf = Buffer.from(key.tokenHash, 'hex');
      if (
        storedBuf.length === candidateBuf.length &&
        crypto.timingSafeEqual(candidateBuf, storedBuf)
      ) {
        matchedKey = key;
        break;
      }
    }
    if (!matchedKey) return null;

    const ownerEmail = String(matchedKey.ownerEmail || '').trim().toLowerCase();
    const allowed = getAllowedAdminEmails();
    if (!ownerEmail || !allowed.includes(ownerEmail)) return null;

    const adminUsers = ensureAdminUsers(store.adminUsers);
    const adminUser = adminUsers.find((u) => u.email === ownerEmail && u.ativo !== false);
    if (!adminUser) return null;

    matchedKey.ultimoUsoEm = new Date().toISOString();
    saveStore(store);

    return {
      user: {
        email: adminUser.email,
        nome: adminUser.nome,
        cargo: adminUser.cargo,
      },
      apiKey: {
        id: matchedKey.id,
        nome: matchedKey.nome,
        prefixo: matchedKey.prefixo,
      },
    };
  }

  async function handleApiV1(req, res, url) {
    const { pathname, searchParams } = url;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...API_V1_CORS_HEADERS,
        'Cache-Control': 'no-store',
      });
      res.end();
      return;
    }

    // Public OpenAPI spec (no auth required)
    if (pathname === '/api/v1/openapi.json' && req.method === 'GET') {
      return sendV1Json(res, 200, buildOpenApiSpec(getPublicOrigin(req)));
    }

    // All remaining /api/v1/* endpoints require Bearer API key
    const auth = authenticateApiV1(req);
    if (!auth) {
      return sendV1Json(res, 401, {
        ok: false,
        error: 'Chave de API ausente, inválida ou revogada.',
      });
    }

    const store = getStore();

    // GET /api/v1/me
    if (pathname === '/api/v1/me' && req.method === 'GET') {
      return sendV1Json(res, 200, {
        ok: true,
        user: auth.user,
        apiKey: auth.apiKey,
      });
    }

    // GET /api/v1/stats
    if (pathname === '/api/v1/stats' && req.method === 'GET') {
      return sendV1Json(res, 200, {
        ok: true,
        stats: buildAdminOverview().stats,
      });
    }

    // --- Notícias ---
    if (pathname === '/api/v1/noticias' && req.method === 'GET') {
      const statusFilter = (searchParams.get('status') || '').trim();
      const tipoFilter = (searchParams.get('tipo') || '').trim();
      const limitRaw = searchParams.get('limit');
      const offsetRaw = searchParams.get('offset');

      let list = [...store.noticias].sort(
        (a, b) => new Date(b.publicadaEm || 0) - new Date(a.publicadaEm || 0)
      );

      if (statusFilter === 'publicada' || statusFilter === 'rascunho') {
        list = list.filter((n) => n.status === statusFilter);
      }
      if (tipoFilter === 'autoral' || tipoFilter === 'externa') {
        list = list.filter((n) => n.tipo === tipoFilter);
      }

      const total = list.length;
      const offset =
        offsetRaw !== null && offsetRaw !== '' && Number.isFinite(Number(offsetRaw))
          ? Math.max(0, Math.floor(Number(offsetRaw)))
          : 0;
      const limit =
        limitRaw !== null && limitRaw !== '' && Number.isFinite(Number(limitRaw))
          ? Math.min(500, Math.max(1, Math.floor(Number(limitRaw))))
          : null;

      const sliced = limit !== null ? list.slice(offset, offset + limit) : list.slice(offset);
      return sendV1Json(res, 200, {
        ok: true,
        total,
        count: sliced.length,
        offset,
        limit,
        noticias: sliced,
      });
    }

    if (pathname === '/api/v1/noticias' && req.method === 'POST') {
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

        let publicadaEm = new Date().toISOString();
        if (typeof body.publicadaEm === 'string' && body.publicadaEm.trim()) {
          const parsedDate = new Date(body.publicadaEm);
          if (Number.isNaN(parsedDate.getTime())) {
            return sendV1Json(res, 400, { ok: false, error: 'Data publicadaEm inválida.' });
          }
          publicadaEm = parsedDate.toISOString();
        }

        if (!titulo || !resumo) {
          return sendV1Json(res, 400, {
            ok: false,
            error: 'Título e resumo são obrigatórios.',
          });
        }
        if (tipo === 'externa' && !link) {
          return sendV1Json(res, 400, {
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
        return sendV1Json(res, 201, { ok: true, noticia: item });
      } catch (err) {
        const code = err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
        return sendV1Json(res, code, { ok: false, error: 'Dados inválidos para notícia.' });
      }
    }

    if (pathname.startsWith('/api/v1/noticias/')) {
      const idOrSlug = safeDecodeParam(pathname.replace('/api/v1/noticias/', ''));
      if (!idOrSlug || idOrSlug.includes('/')) {
        return sendV1Json(res, 404, { ok: false, error: 'Notícia não encontrada.' });
      }

      if (req.method === 'GET') {
        const item = store.noticias.find((n) => n.id === idOrSlug || n.slug === idOrSlug);
        if (!item) {
          return sendV1Json(res, 404, { ok: false, error: 'Notícia não encontrada.' });
        }
        return sendV1Json(res, 200, { ok: true, noticia: item });
      }

      const idx = store.noticias.findIndex((n) => n.id === idOrSlug);
      if (idx === -1) {
        return sendV1Json(res, 404, { ok: false, error: 'Notícia não encontrada.' });
      }

      if (req.method === 'PUT' || req.method === 'PATCH') {
        try {
          const body = await readJsonBody(req, 512 * 1024);
          const item = store.noticias[idx];
          const nextTipo =
            body.tipo === 'autoral' || body.tipo === 'externa' ? body.tipo : item.tipo;
          const nextLink =
            typeof body.link === 'string'
              ? nextTipo === 'externa'
                ? sanitizeSafeUrl(body.link)
                : ''
              : nextTipo === 'autoral'
              ? ''
              : item.link;

          if (nextTipo === 'externa' && !nextLink) {
            return sendV1Json(res, 400, {
              ok: false,
              error: 'Informe um link externo válido (https://...) para notícias externas.',
            });
          }

          item.tipo = nextTipo;
          item.link = nextLink;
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
          if (typeof body.slug === 'string' && body.slug.trim()) {
            item.slug = ensureUniqueSlug(body.slug, store.noticias, item.id);
          } else if (!item.slug) {
            item.slug = ensureUniqueSlug(item.titulo || item.id, store.noticias, item.id);
          }
          if (body.status === 'rascunho' || body.status === 'publicada') item.status = body.status;
          if (typeof body.publicadaEm === 'string' && body.publicadaEm.trim()) {
            const d = new Date(body.publicadaEm);
            if (Number.isNaN(d.getTime())) {
              return sendV1Json(res, 400, { ok: false, error: 'Data publicadaEm inválida.' });
            }
            item.publicadaEm = d.toISOString();
          }
          saveStore(store);
          return sendV1Json(res, 200, { ok: true, noticia: item });
        } catch (err) {
          const code = err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
          return sendV1Json(res, code, { ok: false, error: 'Dados inválidos.' });
        }
      }

      if (req.method === 'DELETE') {
        store.noticias.splice(idx, 1);
        saveStore(store);
        return sendV1Json(res, 200, { ok: true });
      }
    }

    // --- Comentários ---
    if (pathname === '/api/v1/comentarios' && req.method === 'GET') {
      const statusFilter = (searchParams.get('status') || '').trim();
      const comentariosList = Array.isArray(store.comentarios) ? store.comentarios : [];
      const statusRank = { pendente: 0, aprovado: 1, rejeitado: 2 };
      let list = [...comentariosList].sort((a, b) => {
        const r = (statusRank[a.status] ?? 9) - (statusRank[b.status] ?? 9);
        if (r !== 0) return r;
        return new Date(b.criadoEm || 0) - new Date(a.criadoEm || 0);
      });
      if (['pendente', 'aprovado', 'rejeitado'].includes(statusFilter)) {
        list = list.filter((c) => c.status === statusFilter);
      }
      return sendV1Json(res, 200, { ok: true, total: list.length, comentarios: list });
    }

    if (pathname.startsWith('/api/v1/comentarios/')) {
      const id = safeDecodeParam(pathname.replace('/api/v1/comentarios/', ''));
      if (!Array.isArray(store.comentarios)) store.comentarios = [];
      const idx = id ? store.comentarios.findIndex((c) => c.id === id) : -1;
      if (idx === -1) {
        return sendV1Json(res, 404, { ok: false, error: 'Comentário não encontrado.' });
      }

      if (req.method === 'PATCH') {
        try {
          const body = await readJsonBody(req, 16 * 1024);
          if (!['aprovado', 'rejeitado', 'pendente'].includes(body.status)) {
            return sendV1Json(res, 400, { ok: false, error: 'Status de moderação inválido.' });
          }
          const comment = store.comentarios[idx];
          comment.status = body.status;
          comment.moderadoEm = new Date().toISOString();
          comment.moderadoPor = auth.user.email;
          saveStore(store);
          return sendV1Json(res, 200, { ok: true, comentario: comment });
        } catch {
          return sendV1Json(res, 400, { ok: false, error: 'Dados inválidos.' });
        }
      }

      if (req.method === 'DELETE') {
        store.comentarios.splice(idx, 1);
        saveStore(store);
        return sendV1Json(res, 200, { ok: true });
      }
    }

    // --- Alistamentos ---
    if (pathname === '/api/v1/alistamentos' && req.method === 'GET') {
      const statusFilter = (searchParams.get('status') || '').trim();
      let list = [...store.alistamentos].sort(
        (a, b) => new Date(b.criadoEm || 0) - new Date(a.criadoEm || 0)
      );
      if (['novo', 'contatado', 'nucleo', 'arquivado'].includes(statusFilter)) {
        list = list.filter((a) => a.status === statusFilter);
      }
      return sendV1Json(res, 200, { ok: true, total: list.length, alistamentos: list });
    }

    if (pathname === '/api/v1/alistamentos' && req.method === 'POST') {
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
          return sendV1Json(res, 400, { ok: false, error: 'Informe um e-mail válido.' });
        }
        if (sanitizeWhatsapp(whatsapp).length < 10) {
          return sendV1Json(res, 400, {
            ok: false,
            error: 'Informe um WhatsApp válido com DDD.',
          });
        }
        if (store.alistamentos.some((a) => a.email === email)) {
          return sendV1Json(res, 409, { ok: false, error: 'Este e-mail já está cadastrado.' });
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
        return sendV1Json(res, 201, { ok: true, alistamento: entry });
      } catch {
        return sendV1Json(res, 400, { ok: false, error: 'Dados inválidos.' });
      }
    }

    if (pathname.startsWith('/api/v1/alistamentos/')) {
      const id = safeDecodeParam(pathname.replace('/api/v1/alistamentos/', ''));
      const idx = id ? store.alistamentos.findIndex((a) => a.id === id) : -1;
      if (idx === -1) {
        return sendV1Json(res, 404, { ok: false, error: 'Alistamento não encontrado.' });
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
          return sendV1Json(res, 200, { ok: true, alistamento: item });
        } catch {
          return sendV1Json(res, 400, { ok: false, error: 'Dados inválidos.' });
        }
      }

      if (req.method === 'DELETE') {
        store.alistamentos.splice(idx, 1);
        saveStore(store);
        return sendV1Json(res, 200, { ok: true });
      }
    }

    // --- Enquete ---
    if (pathname === '/api/v1/enquete' && req.method === 'GET') {
      return sendV1Json(res, 200, {
        ok: true,
        enquete: serializePoll(store.enquete),
        historico: store.enquetesHistorico || [],
      });
    }

    if (pathname === '/api/v1/enquete' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 32 * 1024);
        const ativa = body.ativa !== false;
        const pergunta = typeof body.pergunta === 'string' ? body.pergunta.trim() : '';
        const opcoesRaw = Array.isArray(body.opcoes) ? body.opcoes : [];
        const opcoes = opcoesRaw
          .map((item, idx) => ({
            id: `opt-${idx + 1}`,
            texto: String(typeof item === 'object' && item !== null ? item.texto || '' : item || '').trim(),
            votos: 0,
          }))
          .filter((o) => o.texto.length > 0)
          .slice(0, 10);

        if (ativa && (!pergunta || opcoes.length < 2)) {
          return sendV1Json(res, 400, {
            ok: false,
            error: 'Informe a pergunta e pelo menos 2 opções.',
          });
        }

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
        return sendV1Json(res, 201, { ok: true, enquete: serializePoll(store.enquete) });
      } catch {
        return sendV1Json(res, 400, { ok: false, error: 'Dados inválidos para enquete.' });
      }
    }

    if (pathname === '/api/v1/enquete' && req.method === 'PATCH') {
      try {
        const body = await readJsonBody(req, 16 * 1024);
        if (typeof body.ativa !== 'boolean') {
          return sendV1Json(res, 400, {
            ok: false,
            error: 'Informe o campo booleano ativa (true ou false).',
          });
        }
        store.enquete.ativa = body.ativa;
        saveStore(store);
        return sendV1Json(res, 200, {
          ok: true,
          ativa: store.enquete.ativa,
          enquete: serializePoll(store.enquete),
        });
      } catch {
        return sendV1Json(res, 400, { ok: false, error: 'Dados inválidos.' });
      }
    }

    // --- Config ---
    if (pathname === '/api/v1/config' && req.method === 'GET') {
      return sendV1Json(res, 200, { ok: true, siteConfig: store.siteConfig });
    }

    if (pathname === '/api/v1/config' && req.method === 'PUT') {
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
        return sendV1Json(res, 200, { ok: true, siteConfig: store.siteConfig });
      } catch {
        return sendV1Json(res, 400, { ok: false, error: 'Configuração inválida.' });
      }
    }

    // --- Upload ---
    if (pathname === '/api/v1/upload' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 6 * 1024 * 1024);
        const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
        const match = dataUrl.match(
          /^data:(image\/(?:png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/
        );
        if (!match) {
          return sendV1Json(res, 400, {
            ok: false,
            error: 'Formato inválido. Envie PNG, JPG, WEBP ou PDF.',
          });
        }
        const mime = match[1];
        const buffer = Buffer.from(match[2], 'base64');
        if (buffer.length > 4 * 1024 * 1024) {
          return sendV1Json(res, 413, { ok: false, error: 'Arquivo excede o limite de 4 MB.' });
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
        return sendV1Json(res, 201, { ok: true, url: `/uploads/${fileName}` });
      } catch (err) {
        const code = err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
        return sendV1Json(res, code, { ok: false, error: 'Falha no upload do arquivo.' });
      }
    }

    return sendV1Json(res, 404, { ok: false, error: 'Rota da API v1 não encontrada.' });
  }

  return {
    authenticateApiV1,
    handleApiV1,
    buildOpenApiSpec,
  };
}

module.exports = {
  API_V1_CORS_HEADERS,
  hashApiToken,
  generateApiToken,
  sanitizeApiKey,
  normalizeApiKeys,
  buildOpenApiSpec,
  createApiV1Handler,
};
