'use strict';

(() => {
  const TAB_TITLES = {
    overview: 'Visão Geral',
    alistamentos: 'Alistamentos',
    noticias: 'Notícias',
    comentarios: 'Comentários',
    enquete: 'Enquete ao Vivo',
    conteudo: 'Conteúdo do Site',
    usuarios: 'Usuários',
    sistema: 'Segurança & Backup',
  };

  const STATUS_META = {
    novo: { label: 'Novo', cls: 'is-warn' },
    contatado: { label: 'Contatado', cls: 'is-ok' },
    nucleo: { label: 'Em núcleo', cls: 'is-ok' },
    arquivado: { label: 'Arquivado', cls: 'is-muted' },
  };

  let state = {
    activeTab: 'overview',
    stats: {},
    usuarios: [],
    alistamentos: [],
    noticias: [],
    comentarios: [],
    enquete: null,
    enquetesHistorico: [],
    siteConfig: null,
    apiKeys: [],
  };

  let confirmCallback = null;

  // --- Helpers ---
  function esc(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatDateShort(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function toast(message, type = 'info') {
    const stack = document.getElementById('toast-stack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = `toast ${type === 'error' ? 'is-error' : type === 'success' ? 'is-success' : ''}`;
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !url.includes('/login') && !url.includes('/session')) {
      showLogin();
      toast('Sua sessão expirou. Faça login novamente.', 'error');
    }
    return { res, data };
  }

  function syncBodyLock() {
    const drawerOpen = sidebar && sidebar.classList.contains('is-open');
    const modalOpen = Array.from(document.querySelectorAll('.modal-overlay')).some((m) => !m.hidden);
    document.body.classList.toggle('no-scroll', drawerOpen || modalOpen);
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = false;
    syncBodyLock();
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
    syncBodyLock();
  }

  function askConfirm(title, message, onConfirm) {
    document.getElementById('confirm-modal-title').textContent = title;
    document.getElementById('confirm-modal-msg').textContent = message;
    confirmCallback = onConfirm;
    openModal('confirm-modal');
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // --- Shell & Auth ---
  const loginScreen = document.getElementById('login-screen');
  const adminShell = document.getElementById('admin-shell');
  const sidebar = document.getElementById('sidebar');
  const sidebarBackdrop = document.getElementById('sidebar-backdrop');

  function showLogin() {
    loginScreen.hidden = false;
    adminShell.hidden = true;
    setSidebarOpen(false);
  }

  function showShell() {
    loginScreen.hidden = true;
    adminShell.hidden = false;
  }

  function setSidebarOpen(open) {
    if (!sidebar || !sidebarBackdrop) return;
    sidebar.classList.toggle('is-open', open);
    sidebarBackdrop.hidden = !open;
    const menuBtn = document.getElementById('mobile-menu-btn');
    if (menuBtn) menuBtn.setAttribute('aria-expanded', String(open));
    syncBodyLock();
  }

  function switchTab(tab) {
    if (!TAB_TITLES[tab]) return;
    state.activeTab = tab;
    document.getElementById('topbar-title').textContent = TAB_TITLES[tab];

    document.querySelectorAll('.nav-item[data-tab], .bottom-nav-btn[data-tab]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === tab);
    });
    const moreBtn = document.getElementById('bottom-more-btn');
    if (moreBtn) {
      moreBtn.classList.toggle('is-active', tab === 'conteudo' || tab === 'usuarios' || tab === 'sistema');
    }
    document.querySelectorAll('[data-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.panel !== tab;
    });
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  // --- Data Loading ---
  async function loadOverview(silent = false) {
    const { res, data } = await api('/api/admin/overview');
    if (!res.ok || !data.ok) return false;

    state.stats = data.stats || {};
    state.usuarios = data.usuarios || [];
    state.alistamentos = data.alistamentos || [];
    state.noticias = data.noticias || [];
    state.comentarios = data.comentarios || [];
    state.enquete = data.enquete || null;
    state.enquetesHistorico = data.enquetesHistorico || [];
    state.siteConfig = data.siteConfig || null;
    state.oauth = data.oauth || state.oauth || null;
    state.apiKeys = data.apiKeys || [];

    renderAll();
    if (!silent) toast('Dados atualizados.', 'success');
    return true;
  }

  function renderOAuthPanel() {
    const info = state.oauth;
    if (!info) return;
    const pill = document.getElementById('oauth-status-pill');
    const desc = document.getElementById('oauth-status-desc');
    const uriInput = document.getElementById('oauth-redirect-uri');
    const summaryEl = document.getElementById('oauth-users-summary');

    if (pill && desc) {
      if (info.googleEnabled) {
        pill.textContent = 'Ativo';
        pill.className = 'status-pill is-ok';
        desc.textContent = 'Login exclusivo via conta Google habilitado e restrito aos usuários ativos.';
      } else {
        pill.textContent = 'Aguardando credenciais';
        pill.className = 'status-pill is-warn';
        desc.textContent = 'Defina GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET nas variáveis de ambiente da Discloud.';
      }
    }
    if (uriInput && info.redirectUri) uriInput.value = info.redirectUri;
    if (summaryEl) {
      const ativos = state.usuarios.filter((u) => u.ativo).length;
      const total = state.usuarios.length;
      summaryEl.textContent = `${ativos} usuário(s) ativo(s) de ${total} cadastrado(s).`;
    }
  }

  function renderSessionUser(user) {
    const box = document.getElementById('sidebar-user');
    if (!box || !user) return;
    box.hidden = false;
    const nameEl = document.getElementById('sidebar-user-name');
    const emailEl = document.getElementById('sidebar-user-email');
    const imgEl = document.getElementById('sidebar-user-avatar');
    if (nameEl) nameEl.textContent = user.name || 'Administrador';
    if (emailEl) emailEl.textContent = user.email || '';
    if (imgEl) imgEl.src = user.picture || '/assets/logo.png';
  }

  function renderUsuariosTable() {
    const tbody = document.getElementById('usuarios-tbody');
    if (!tbody) return;
    const q = (document.getElementById('filter-usuario-search')?.value || '').trim().toLowerCase();
    const st = document.getElementById('filter-usuario-status')?.value || 'todos';

    const list = state.usuarios.filter((u) => {
      if (st === 'ativo' && !u.ativo) return false;
      if (st === 'inativo' && u.ativo) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        (u.nome || '').toLowerCase().includes(q) ||
        (u.cargo || '').toLowerCase().includes(q)
      );
    });

    const countEl = document.getElementById('usuarios-filter-count');
    if (countEl) {
      countEl.textContent = list.length === 1 ? '1 usuário' : `${list.length} usuários`;
    }

    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--marca-taupe);padding:1.5rem">Nenhum usuário encontrado.</td></tr>';
      return;
    }

    tbody.innerHTML = list
      .map((u) => {
        const isProtected = Boolean(u.protegido);
        const actionsHtml = isProtected
          ? `
              <div class="toolbar-group">
                <button class="btn btn-ghost btn-sm" type="button" data-edit-user="${esc(u.email)}">Editar</button>
                <span class="status-pill is-warn" title="Usuário principal inexcluível">Inexcluível</span>
              </div>
            `
          : `
              <div class="toolbar-group">
                <button class="btn btn-ghost btn-sm" type="button" data-toggle-user="${esc(u.email)}">${u.ativo ? 'Desativar' : 'Ativar'}</button>
                <button class="btn btn-ghost btn-sm" type="button" data-edit-user="${esc(u.email)}">Editar</button>
                <button class="btn btn-danger btn-sm" type="button" data-del-user="${esc(u.email)}">Excluir</button>
              </div>
            `;

        return `
          <tr>
            <td>
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.45rem">
                <strong>${esc(u.nome || u.email)}</strong>
                ${isProtected ? '<span class="status-pill is-warn">Principal</span>' : ''}
              </div>
              <div class="mono" style="color:var(--marca-taupe);margin-top:0.15rem">${esc(u.email)}</div>
            </td>
            <td>${esc(u.cargo || 'Administrador')}</td>
            <td>
              <span class="status-pill ${u.ativo ? 'is-ok' : 'is-muted'}">${u.ativo ? 'Ativo' : 'Inativo'}</span>
            </td>
            <td class="mono" style="color:var(--marca-taupe)">${u.ultimoAcessoEm ? formatDateTime(u.ultimoAcessoEm) : 'Nunca acessou'}</td>
            <td class="cell-actions">${actionsHtml}</td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-toggle-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = state.usuarios.find((x) => x.email === btn.dataset.toggleUser);
        if (!item) return;
        const { res, data } = await api(`/api/admin/usuarios/${encodeURIComponent(item.email)}`, {
          method: 'PATCH',
          body: JSON.stringify({ ativo: !item.ativo }),
        });
        if (res.ok && data.ok) {
          toast(item.ativo ? 'Usuário desativado.' : 'Usuário reativado.', 'success');
          loadOverview(true);
        } else {
          toast(data.error || 'Erro ao atualizar usuário.', 'error');
        }
      });
    });

    tbody.querySelectorAll('[data-edit-user]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.usuarios.find((x) => x.email === btn.dataset.editUser);
        if (!item) return;
        document.getElementById('usuario-modal-title').textContent = 'Editar usuário';
        document.getElementById('um-original-email').value = item.email;
        document.getElementById('um-email').value = item.email;
        document.getElementById('um-email').disabled = true;
        document.getElementById('um-nome').value = item.nome || '';
        document.getElementById('um-cargo').value = item.cargo || '';
        openModal('usuario-modal');
      });
    });

    tbody.querySelectorAll('[data-del-user]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.usuarios.find((x) => x.email === btn.dataset.delUser);
        if (!item || item.protegido) return;
        askConfirm('Excluir usuário', `Revogar o acesso administrativo de ${item.email}?`, async () => {
          const { res, data } = await api(`/api/admin/usuarios/${encodeURIComponent(item.email)}`, {
            method: 'DELETE',
          });
          if (res.ok && data.ok) {
            toast('Usuário removido.', 'success');
            loadOverview(true);
          } else {
            toast(data.error || 'Não foi possível excluir usuário.', 'error');
          }
        });
      });
    });
  }

  function renderApiKeysList() {
    const container = document.getElementById('api-keys-list');
    if (!container) return;

    const list = Array.isArray(state.apiKeys) ? state.apiKeys : [];
    if (!list.length) {
      container.innerHTML =
        '<div class="empty-state">Nenhuma chave de API ativa. Gere uma chave acima para integrar serviços externos.</div>';
      return;
    }

    container.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Nome</th>
              <th>Prefixo</th>
              <th>Responsável</th>
              <th>Criada em</th>
              <th>Último uso</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map(
                (k) => `
                  <tr>
                    <td><strong>${esc(k.nome || 'Chave sem nome')}</strong></td>
                    <td>
                      <span class="api-key-meta-label">Prefixo:</span>
                      <code class="api-key-prefix">${esc(k.prefixo || '—')}</code>
                    </td>
                    <td class="mono" style="color:var(--marca-taupe)">
                      <span class="api-key-meta-label">Responsável:</span>
                      ${esc(k.ownerEmail || '—')}
                    </td>
                    <td class="mono" style="color:var(--marca-taupe)">
                      <span class="api-key-meta-label">Criada em:</span>
                      ${formatDateTime(k.criadoEm)}
                    </td>
                    <td class="mono" style="color:var(--marca-taupe)">
                      <span class="api-key-meta-label">Último uso:</span>
                      ${k.ultimoUsoEm ? formatDateTime(k.ultimoUsoEm) : 'Nunca usada'}
                    </td>
                    <td class="cell-actions">
                      <button class="btn btn-danger btn-sm" type="button" data-revoke-api-key="${esc(k.id)}">Revogar</button>
                    </td>
                  </tr>
                `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('[data-revoke-api-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.apiKeys.find((x) => x.id === btn.dataset.revokeApiKey);
        if (!item) return;
        askConfirm(
          'Revogar chave de API',
          `Revogar permanentemente a chave "${item.nome || item.prefixo}"? Integrações que usam esta chave perderão acesso imediatamente.`,
          async () => {
            const { res, data } = await api(`/api/admin/api-keys/${encodeURIComponent(item.id)}`, {
              method: 'DELETE',
            });
            if (res.ok && data.ok) {
              toast('Chave de API revogada.', 'success');
              loadOverview(true);
            } else {
              toast(data.error || 'Não foi possível revogar a chave de API.', 'error');
            }
          }
        );
      });
    });
  }

  function renderAll() {
    renderKPIs();
    renderOverviewPanels();
    renderAlistamentosTable();
    renderNoticiasList();
    renderComentariosList();
    renderEnquetePanel();
    populateSiteConfigForm();
    renderUsuariosTable();
    renderOAuthPanel();
    renderApiKeysList();
  }

  // --- Render: KPIs & Overview ---
  function renderKPIs() {
    const s = state.stats;
    document.getElementById('badge-alistamentos').textContent = s.totalAlistamentos ?? 0;
    document.getElementById('badge-noticias').textContent = s.noticiasPublicadas ?? 0;
    const badgeComentarios = document.getElementById('badge-comentarios');
    if (badgeComentarios) badgeComentarios.textContent = s.comentariosPendentes ?? 0;
    document.getElementById('badge-votos').textContent = s.totalVotosEnquete ?? 0;
    const badgeUsuarios = document.getElementById('badge-usuarios');
    if (badgeUsuarios) badgeUsuarios.textContent = s.totalUsuariosAtivos ?? state.usuarios.length ?? 1;

    document.getElementById('kpi-alistamentos').textContent = s.totalAlistamentos ?? 0;
    document.getElementById('kpi-alistamentos-sub').textContent = `${s.alistamentosUltimos7Dias ?? 0} nos últimos 7 dias`;
    document.getElementById('kpi-noticias').textContent = s.noticiasPublicadas ?? 0;
    document.getElementById('kpi-noticias-sub').textContent = `${s.noticiasRascunho ?? 0} rascunho(s)`;
    document.getElementById('kpi-votos').textContent = s.totalVotosEnquete ?? 0;
    document.getElementById('kpi-votos-sub').textContent = s.enqueteAtiva ? 'Enquete ativa no site' : 'Enquete pausada';
    document.getElementById('kpi-status-alistamento').textContent = s.alistamentoAberto ? 'ABERTO' : 'PAUSADO';
  }

  function renderPollBarsHtml(enquete) {
    if (!enquete || !Array.isArray(enquete.opcoes)) {
      return '<div class="empty-state">Nenhuma enquete cadastrada.</div>';
    }
    const total = enquete.opcoes.reduce((sum, o) => sum + (Number(o.votos) || 0), 0);
    return enquete.opcoes
      .map((o) => {
        const pct = total > 0 ? Math.round((o.votos / total) * 100) : 0;
        return `
          <div class="poll-bar-row">
            <span class="poll-bar-fill" style="width:${pct}%"></span>
            <span class="poll-bar-text">${esc(o.texto)}</span>
            <span class="poll-bar-stats">${pct}% (${o.votos})</span>
          </div>
        `;
      })
      .join('');
  }

  function renderOverviewPanels() {
    const recent = state.alistamentos.slice(0, 5);
    const box = document.getElementById('overview-alistamentos');
    if (!recent.length) {
      box.innerHTML = '<div class="empty-state">Nenhum alistamento registrado ainda.</div>';
    } else {
      box.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>E-mail</th><th>WhatsApp</th><th>Status</th></tr></thead>
            <tbody>
              ${recent
                .map((a) => {
                  const m = STATUS_META[a.status] || STATUS_META.novo;
                  return `
                    <tr>
                      <td>${esc(a.email)}</td>
                      <td class="mono">${esc(a.whatsapp)}</td>
                      <td><span class="status-pill ${m.cls}">${m.label}</span></td>
                    </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    document.getElementById('overview-poll-question').textContent = state.enquete
      ? `${state.enquete.pergunta} (${state.enquete.ativa ? 'Ativa' : 'Pausada'})`
      : 'Sem enquete ativa';
    document.getElementById('overview-poll-bars').innerHTML = renderPollBarsHtml(state.enquete);
  }

  // --- Render: Alistamentos ---
  function getFilteredAlistamentos() {
    const q = (document.getElementById('filter-alistamento-search').value || '').trim().toLowerCase();
    const st = document.getElementById('filter-alistamento-status').value;
    return state.alistamentos.filter((a) => {
      if (st !== 'todos' && a.status !== st) return false;
      if (!q) return true;
      return (
        a.email.toLowerCase().includes(q) ||
        a.whatsapp.toLowerCase().includes(q) ||
        (a.nucleo || '').toLowerCase().includes(q) ||
        (a.notas || '').toLowerCase().includes(q)
      );
    });
  }

  function renderAlistamentosTable() {
    const list = getFilteredAlistamentos();
    document.getElementById('alistamentos-filter-count').textContent =
      list.length === 1 ? '1 registro' : `${list.length} registros`;

    const tbody = document.getElementById('alistamentos-tbody');
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--marca-taupe);padding:1.5rem">Nenhum alistamento encontrado.</td></tr>';
      return;
    }

    tbody.innerHTML = list
      .map((a) => {
        const digits = a.whatsapp.replace(/\D/g, '');
        const waHref = digits.length >= 10 ? `https://wa.me/${digits.startsWith('55') ? digits : `55${digits}`}` : '';
        return `
          <tr>
            <td>
              <div><strong>${esc(a.email)}</strong></div>
              <div class="mono" style="color:var(--marca-taupe);margin-top:0.2rem">
                ${esc(a.whatsapp)}
                ${waHref ? `<a class="wa-pill" href="${waHref}" target="_blank" rel="noopener noreferrer">WhatsApp ↗</a>` : ''}
              </div>
            </td>
            <td>
              <select class="select" data-inline-status="${esc(a.id)}" aria-label="Status de ${esc(a.email)}">
                <option value="novo" ${a.status === 'novo' ? 'selected' : ''}>Novo</option>
                <option value="contatado" ${a.status === 'contatado' ? 'selected' : ''}>Contatado</option>
                <option value="nucleo" ${a.status === 'nucleo' ? 'selected' : ''}>Em núcleo</option>
                <option value="arquivado" ${a.status === 'arquivado' ? 'selected' : ''}>Arquivado</option>
              </select>
            </td>
            <td>
              <div>${a.nucleo ? esc(a.nucleo) : '<span style="color:var(--marca-taupe)">Sem núcleo</span>'}</div>
              ${a.notas ? `<div class="field-hint">${esc(a.notas)}</div>` : ''}
            </td>
            <td class="mono" style="color:var(--marca-taupe)">${formatDateTime(a.criadoEm)}</td>
            <td class="cell-actions">
              <div class="toolbar-group">
                <button class="btn btn-ghost btn-sm" type="button" data-edit-alistamento="${esc(a.id)}">Editar</button>
                <button class="btn btn-danger btn-sm" type="button" data-del-alistamento="${esc(a.id)}">Excluir</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-inline-status]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const id = sel.dataset.inlineStatus;
        const { res } = await api(`/api/admin/alistamentos/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: sel.value }),
        });
        if (res.ok) {
          toast('Status atualizado.', 'success');
          loadOverview(true);
        } else {
          toast('Erro ao atualizar status.', 'error');
        }
      });
    });

    tbody.querySelectorAll('[data-edit-alistamento]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.alistamentos.find((x) => x.id === btn.dataset.editAlistamento);
        if (!item) return;
        document.getElementById('alistamento-modal-title').textContent = 'Editar contato';
        document.getElementById('am-id').value = item.id;
        document.getElementById('am-email').value = item.email;
        document.getElementById('am-email').disabled = true;
        document.getElementById('am-whatsapp').value = item.whatsapp;
        document.getElementById('am-status').value = item.status || 'novo';
        document.getElementById('am-nucleo').value = item.nucleo || '';
        document.getElementById('am-notas').value = item.notas || '';
        openModal('alistamento-modal');
      });
    });

    tbody.querySelectorAll('[data-del-alistamento]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.alistamentos.find((x) => x.id === btn.dataset.delAlistamento);
        if (!item) return;
        askConfirm('Excluir contato', `Deseja remover ${item.email} da base de alistamentos?`, async () => {
          const { res } = await api(`/api/admin/alistamentos/${encodeURIComponent(item.id)}`, {
            method: 'DELETE',
          });
          if (res.ok) {
            toast('Contato removido.', 'success');
            loadOverview(true);
          } else {
            toast('Não foi possível excluir.', 'error');
          }
        });
      });
    });
  }

  function exportAlistamentosCsv() {
    if (!state.alistamentos.length) {
      toast('Não há alistamentos para exportar.', 'error');
      return;
    }
    const header = ['Email', 'WhatsApp', 'Status', 'Nucleo', 'Notas', 'Data'];
    const rows = state.alistamentos.map((a) => [
      a.email,
      a.whatsapp,
      a.status,
      a.nucleo || '',
      (a.notas || '').replace(/\r?\n/g, ' '),
      formatDateTime(a.criadoEm),
    ]);
    const csv =
      '\uFEFF' +
      [header, ...rows]
        .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';'))
        .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `alistamentos-exercito-comuna-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast('CSV exportado!', 'success');
  }

  // --- Render: Notícias ---
  function slugifyClient(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80);
  }

  let nmSlugTouched = false;

  function syncNewsModalTypeUI() {
    const tipo = document.getElementById('nm-tipo').value;
    const isAutoral = tipo !== 'externa';
    document.getElementById('nm-autoral-fields').hidden = !isAutoral;
    document.getElementById('nm-editor-block').hidden = !isAutoral;
    document.getElementById('nm-externa-fields').hidden = isAutoral;
    document.getElementById('nm-link').required = !isAutoral;
  }

  function updateSlugPreview() {
    const raw = document.getElementById('nm-slug').value || document.getElementById('nm-titulo').value;
    const slug = slugifyClient(raw) || 'reportagem';
    document.getElementById('nm-slug-preview').textContent = `/noticias/${slug}`;
  }

  function renderAdminMarkdownPreview(rawText) {
    const text = String(rawText || '').replace(/\r\n?/g, '\n').trim();
    if (!text) return '<p style="color:var(--marca-taupe)">Nada escrito ainda.</p>';
    const fmtInline = (s) =>
      esc(s)
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
          const clean = url.replace(/&amp;/g, '&');
          if (!/^(\/|https?:\/\/)/i.test(clean)) return label;
          return `<a href="${esc(clean)}" target="_blank" rel="noopener noreferrer" style="color:var(--marca-ouro);text-decoration:underline">${label}</a>`;
        })
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');

    const lines = text.split('\n');
    const out = [];
    let inList = false;
    let para = [];
    const flushPara = () => {
      if (!para.length) return;
      out.push(`<p>${para.map(fmtInline).join('<br>')}</p>`);
      para = [];
    };
    const closeList = () => {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
    };
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        flushPara();
        closeList();
        continue;
      }
      const imgMatch = line.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
      if (imgMatch && /^(\/|https?:\/\/)/i.test(imgMatch[2].trim())) {
        flushPara();
        closeList();
        out.push(`<figure><img src="${esc(imgMatch[2].trim())}" alt="${esc(imgMatch[1].trim() || 'Imagem')}"></figure>`);
        continue;
      }
      if (line.startsWith('### ')) {
        flushPara();
        closeList();
        out.push(`<h3>${fmtInline(line.slice(4).trim())}</h3>`);
        continue;
      }
      if (line.startsWith('## ')) {
        flushPara();
        closeList();
        out.push(`<h2>${fmtInline(line.slice(3).trim())}</h2>`);
        continue;
      }
      if (line.startsWith('> ')) {
        flushPara();
        closeList();
        out.push(`<blockquote><p>${fmtInline(line.slice(2).trim())}</p></blockquote>`);
        continue;
      }
      if (/^[-*]\s+/.test(line)) {
        flushPara();
        if (!inList) {
          out.push('<ul>');
          inList = true;
        }
        out.push(`<li>${fmtInline(line.replace(/^[-*]\s+/, '').trim())}</li>`);
        continue;
      }
      closeList();
      para.push(line);
    }
    flushPara();
    closeList();
    return out.join('\n');
  }

  function setNewsEditorMode(mode) {
    const isPreview = mode === 'preview';
    const tabWrite = document.getElementById('nm-tab-write');
    const tabPreview = document.getElementById('nm-tab-preview');
    const toolbar = document.getElementById('nm-md-toolbar');
    const textarea = document.getElementById('nm-conteudo');
    const preview = document.getElementById('nm-editor-preview');

    tabWrite.classList.toggle('is-active', !isPreview);
    tabWrite.setAttribute('aria-selected', !isPreview ? 'true' : 'false');
    tabPreview.classList.toggle('is-active', isPreview);
    tabPreview.setAttribute('aria-selected', isPreview ? 'true' : 'false');
    toolbar.hidden = isPreview;
    textarea.hidden = isPreview;
    preview.hidden = !isPreview;
    if (isPreview) {
      preview.innerHTML = renderAdminMarkdownPreview(textarea.value);
    }
  }

  function setAnaliseEditorMode(mode) {
    const isPreview = mode === 'preview';
    const tabWrite = document.getElementById('nm-analise-tab-write');
    const tabPreview = document.getElementById('nm-analise-tab-preview');
    const toolbar = document.getElementById('nm-analise-toolbar');
    const textarea = document.getElementById('nm-analise');
    const preview = document.getElementById('nm-analise-preview');

    tabWrite.classList.toggle('is-active', !isPreview);
    tabWrite.setAttribute('aria-selected', !isPreview ? 'true' : 'false');
    tabPreview.classList.toggle('is-active', isPreview);
    tabPreview.setAttribute('aria-selected', isPreview ? 'true' : 'false');
    toolbar.hidden = isPreview;
    textarea.hidden = isPreview;
    preview.hidden = !isPreview;
    if (isPreview) {
      preview.innerHTML = renderAdminMarkdownPreview(textarea.value);
    }
  }

  function addFonteRow(titulo = '', url = '') {
    const list = document.getElementById('nm-fontes-list');
    const row = document.createElement('div');
    row.className = 'source-row';
    row.innerHTML = `
      <input type="text" class="input fonte-titulo-input" placeholder="Ex.: IBGE — Publicação original" value="${esc(titulo)}">
      <input type="url" class="input fonte-url-input" placeholder="https://... (opcional)" value="${esc(url)}">
      <button type="button" class="btn btn-danger btn-sm btn-remove-fonte" title="Remover fonte">✕</button>
    `;
    row.querySelector('.btn-remove-fonte').addEventListener('click', () => {
      row.remove();
    });
    list.appendChild(row);
  }

  function resetFontesBuilder(fontes = []) {
    const list = document.getElementById('nm-fontes-list');
    list.innerHTML = '';
    if (Array.isArray(fontes) && fontes.length) {
      fontes.forEach((f) => addFonteRow(f.titulo || '', f.url || ''));
    } else {
      addFonteRow('', '');
    }
  }

  function collectFontesFromForm() {
    return Array.from(document.querySelectorAll('#nm-fontes-list .source-row'))
      .map((row) => ({
        titulo: (row.querySelector('.fonte-titulo-input')?.value || '').trim(),
        url: (row.querySelector('.fonte-url-input')?.value || '').trim(),
      }))
      .filter((f) => f.titulo.length > 0);
  }

  let noticiasPage = 1;
  let noticiasPageSize = 5;

  function getFilteredNoticias() {
    const q = (document.getElementById('filter-noticia-search')?.value || '').trim().toLowerCase();
    const filter = document.getElementById('filter-noticia-status')?.value || 'todas';
    return state.noticias.filter((n) => {
      const isDraft = n.status === 'rascunho';
      const isAutoral = n.tipo !== 'externa';
      if (filter === 'publicada' && isDraft) return false;
      if (filter === 'rascunho' && !isDraft) return false;
      if (filter === 'autoral' && !isAutoral) return false;
      if (filter === 'externa' && isAutoral) return false;
      if (!q) return true;
      return (
        (n.titulo || '').toLowerCase().includes(q) ||
        (n.resumo || '').toLowerCase().includes(q) ||
        (n.categoria || '').toLowerCase().includes(q) ||
        (n.autor || '').toLowerCase().includes(q)
      );
    });
  }

  function renderNoticiasPagination(totalItems, totalPages, startIdx, endIdx) {
    const nav = document.getElementById('noticias-pagination');
    if (!nav) return;

    if (totalItems === 0 || totalPages <= 1) {
      if (totalItems > 0) {
        nav.hidden = false;
        nav.innerHTML = `<p class="pagination-info">Mostrando ${totalItems} de ${totalItems} ${totalItems === 1 ? 'publicação' : 'publicações'}</p>`;
      } else {
        nav.hidden = true;
        nav.innerHTML = '';
      }
      return;
    }

    const pageButtons = [];
    for (let p = 1; p <= totalPages; p += 1) {
      pageButtons.push(
        `<button type="button" class="pagination-btn ${p === noticiasPage ? 'is-active' : ''}" data-news-page="${p}" aria-label="Página ${p}" ${p === noticiasPage ? 'aria-current="page"' : ''}>${p}</button>`
      );
    }

    nav.hidden = false;
    nav.innerHTML = `
      <p class="pagination-info">Mostrando ${startIdx + 1}–${endIdx} de ${totalItems} publicações</p>
      <div class="pagination-controls">
        <button type="button" class="pagination-btn" data-news-page="${noticiasPage - 1}" ${noticiasPage <= 1 ? 'disabled' : ''}>← Anterior</button>
        ${pageButtons.join('')}
        <button type="button" class="pagination-btn" data-news-page="${noticiasPage + 1}" ${noticiasPage >= totalPages ? 'disabled' : ''}>Próxima →</button>
      </div>
    `;

    nav.querySelectorAll('[data-news-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextPage = Number(btn.dataset.newsPage);
        if (!Number.isFinite(nextPage) || nextPage < 1 || nextPage > totalPages || nextPage === noticiasPage) return;
        noticiasPage = nextPage;
        renderNoticiasList();
        document.getElementById('tab-noticias')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  function renderNoticiasList() {
    const wrap = document.getElementById('noticias-admin-list');
    const filtered = getFilteredNoticias();

    if (!state.noticias.length) {
      wrap.innerHTML =
        '<div class="empty-state">Nenhuma notícia cadastrada ainda. Clique em <strong>+ Nova notícia</strong> para publicar no carrossel do site.</div>';
      renderNoticiasPagination(0, 0, 0, 0);
      return;
    }

    if (!filtered.length) {
      wrap.innerHTML =
        '<div class="empty-state">Nenhuma publicação encontrada com esse filtro.</div>';
      renderNoticiasPagination(0, 0, 0, 0);
      return;
    }

    const totalItems = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / noticiasPageSize));
    if (noticiasPage > totalPages) noticiasPage = totalPages;
    if (noticiasPage < 1) noticiasPage = 1;

    const startIdx = (noticiasPage - 1) * noticiasPageSize;
    const endIdx = Math.min(startIdx + noticiasPageSize, totalItems);
    const pageItems = filtered.slice(startIdx, endIdx);

    wrap.innerHTML = pageItems
      .map((n, idx) => {
        const img = n.imagem || `/assets/news-fallback-${((startIdx + idx) % 3) + 1}.png`;
        const isDraft = n.status === 'rascunho';
        const isAutoral = n.tipo !== 'externa';
        const pageUrl = isAutoral && n.slug ? `/noticias/${encodeURIComponent(n.slug)}` : '';
        const fontesCount = Array.isArray(n.fontes) ? n.fontes.length : 0;
        const hasAnalise = Boolean(n.analiseEditorial && n.analiseEditorial.trim());
        return `
          <article class="news-admin-card">
            <img class="news-thumb" src="${esc(img)}" alt="${esc(n.titulo)}">
            <div>
              <div class="toolbar-group" style="margin-bottom:0.35rem">
                <span class="status-pill ${isDraft ? 'is-muted' : 'is-ok'}">${isDraft ? 'Rascunho' : 'Publicada'}</span>
                <span class="status-pill ${isAutoral ? 'is-warn' : 'is-muted'}">${isAutoral ? esc(n.categoria || 'Reportagem') : 'Link externo'}</span>
                ${isAutoral && hasAnalise ? '<span class="status-pill is-ok">Com análise editorial</span>' : ''}
                ${isAutoral && fontesCount ? `<span class="field-hint">${fontesCount} fonte${fontesCount > 1 ? 's' : ''}</span>` : ''}
                <span class="field-hint">${formatDateShort(n.publicadaEm)}</span>
              </div>
              <h3 style="margin:0;font-family:var(--font-display);font-weight:400;text-transform:uppercase;font-size:1.1rem">${esc(n.titulo)}</h3>
              <p style="margin:0.35rem 0 0;color:var(--marca-areia);font-size:0.93rem">${esc(n.resumo)}</p>
              ${
                pageUrl
                  ? `<a href="${esc(pageUrl)}" target="_blank" rel="noopener noreferrer" class="field-hint mono" style="color:var(--marca-ouro)">${esc(pageUrl)} ↗</a>`
                  : n.link
                  ? `<a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer" class="field-hint" style="color:var(--marca-ouro)">${esc(n.link)} ↗</a>`
                  : ''
              }
            </div>
            <div class="news-card-actions">
              ${pageUrl ? `<a class="btn btn-ghost btn-sm" href="${esc(pageUrl)}" target="_blank" rel="noopener noreferrer">Abrir ↗</a>` : ''}
              <button class="btn btn-ghost btn-sm" type="button" data-toggle-news="${esc(n.id)}">${isDraft ? 'Publicar' : 'Ocultar'}</button>
              <button class="btn btn-ghost btn-sm" type="button" data-edit-news="${esc(n.id)}">Editar</button>
              <button class="btn btn-danger btn-sm" type="button" data-del-news="${esc(n.id)}">Excluir</button>
            </div>
          </article>
        `;
      })
      .join('');

    renderNoticiasPagination(totalItems, totalPages, startIdx, endIdx);

    wrap.querySelectorAll('[data-toggle-news]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = state.noticias.find((x) => x.id === btn.dataset.toggleNews);
        if (!item) return;
        const nextStatus = item.status === 'rascunho' ? 'publicada' : 'rascunho';
        const { res } = await api(`/api/admin/noticias/${encodeURIComponent(item.id)}`, {
          method: 'PUT',
          body: JSON.stringify({ status: nextStatus }),
        });
        if (res.ok) {
          toast(nextStatus === 'publicada' ? 'Notícia publicada!' : 'Movida para rascunho.', 'success');
          loadOverview(true);
        }
      });
    });

    wrap.querySelectorAll('[data-edit-news]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.noticias.find((x) => x.id === btn.dataset.editNews);
        if (!item) return;
        openNewsModal(item);
      });
    });

    wrap.querySelectorAll('[data-del-news]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.noticias.find((x) => x.id === btn.dataset.delNews);
        if (!item) return;
        askConfirm('Excluir notícia', `Excluir permanentemente “${item.titulo}”?`, async () => {
          const { res } = await api(`/api/admin/noticias/${encodeURIComponent(item.id)}`, {
            method: 'DELETE',
          });
          if (res.ok) {
            toast('Notícia excluída.', 'success');
            loadOverview(true);
          }
        });
      });
    });
  }

  function openNewsModal(item = null) {
    document.getElementById('noticia-modal-title').textContent = item ? 'Editar publicação' : 'Nova publicação';
    document.getElementById('nm-id').value = item ? item.id : '';
    document.getElementById('nm-tipo').value = item ? item.tipo || (item.link ? 'externa' : 'autoral') : 'autoral';
    document.getElementById('nm-titulo').value = item ? item.titulo : '';
    document.getElementById('nm-subtitulo').value = item ? item.subtitulo || '' : '';
    document.getElementById('nm-categoria').value = item ? item.categoria || 'Reportagem' : 'Reportagem';
    document.getElementById('nm-autor').value = item ? item.autor || 'Redação Exército Comuna' : 'Redação Exército Comuna';
    document.getElementById('nm-slug').value = item ? item.slug || '' : '';
    document.getElementById('nm-resumo').value = item ? item.resumo : '';
    document.getElementById('nm-conteudo').value = item ? item.conteudo || '' : '';
    document.getElementById('nm-analise').value = item ? item.analiseEditorial || '' : '';
    document.getElementById('nm-status').value = item ? item.status || 'publicada' : 'publicada';
    document.getElementById('nm-data').value = (item?.publicadaEm || new Date().toISOString()).slice(0, 10);
    document.getElementById('nm-link').value = item ? item.link || '' : '';
    document.getElementById('nm-imagem').value = item ? item.imagem || '' : '';
    document.getElementById('nm-imagem-file').value = '';
    resetFontesBuilder(item?.fontes || []);
    nmSlugTouched = Boolean(item && item.slug);
    syncNewsModalTypeUI();
    updateSlugPreview();
    setNewsEditorMode('write');
    setAnaliseEditorMode('write');
    updatePresetSelection();
    openModal('noticia-modal');
  }

  function updatePresetSelection() {
    const val = document.getElementById('nm-imagem').value.trim();
    document.querySelectorAll('[data-preset-img]').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.presetImg === val);
    });
  }

  // --- Render: Comentários ---
  function renderComentariosList() {
    const wrap = document.getElementById('comentarios-admin-list');
    const countEl = document.getElementById('comentarios-filter-count');
    if (!wrap) return;

    const q = (document.getElementById('filter-comentario-search')?.value || '').trim().toLowerCase();
    const st = document.getElementById('filter-comentario-status')?.value || 'todos';
    const list = (state.comentarios || []).filter((c) => {
      if (st !== 'todos' && c.status !== st) return false;
      if (!q) return true;
      return (
        (c.nome || '').toLowerCase().includes(q) ||
        (c.cidade || '').toLowerCase().includes(q) ||
        (c.mensagem || '').toLowerCase().includes(q) ||
        (c.noticiaTitulo || '').toLowerCase().includes(q)
      );
    });

    if (countEl) {
      countEl.textContent = list.length === 1 ? '1 comentário' : `${list.length} comentários`;
    }

    if (!list.length) {
      wrap.innerHTML =
        '<div class="empty-state">Nenhum comentário encontrado neste filtro.</div>';
      return;
    }

    const statusMeta = {
      pendente: { label: 'Pendente', pill: 'is-warn', card: 'is-pending' },
      aprovado: { label: 'Aprovado', pill: 'is-ok', card: 'is-approved' },
      rejeitado: { label: 'Rejeitado', pill: 'is-muted', card: '' },
    };

    wrap.innerHTML = list
      .map((c) => {
        const meta = statusMeta[c.status] || statusMeta.pendente;
        const articleHref = c.noticiaSlug ? `/noticias/${encodeURIComponent(c.noticiaSlug)}#comentarios` : '';
        return `
          <article class="comment-admin-card ${meta.card}">
            <div class="toolbar-group" style="justify-content:space-between">
              <div class="toolbar-group">
                <span class="status-pill ${meta.pill}">${meta.label}</span>
                <strong>${esc(c.nome)}</strong>
                ${c.cidade ? `<span class="field-hint">· ${esc(c.cidade)}</span>` : ''}
              </div>
              <span class="field-hint mono">${formatDateTime(c.criadoEm)}</span>
            </div>
            <div class="field-hint">
              Reportagem: ${
                articleHref
                  ? `<a href="${esc(articleHref)}" target="_blank" rel="noopener noreferrer" style="color:var(--marca-ouro)">${esc(c.noticiaTitulo || c.noticiaSlug)} ↗</a>`
                  : esc(c.noticiaTitulo || '—')
              }
            </div>
            <p class="comment-admin-msg">${esc(c.mensagem)}</p>
            <div class="toolbar-group">
              ${
                c.status !== 'aprovado'
                  ? `<button class="btn btn-gold btn-sm" type="button" data-mod-comment="${esc(c.id)}" data-mod-status="aprovado">Aprovar e publicar</button>`
                  : ''
              }
              ${
                c.status !== 'rejeitado'
                  ? `<button class="btn btn-ghost btn-sm" type="button" data-mod-comment="${esc(c.id)}" data-mod-status="rejeitado">Rejeitar</button>`
                  : ''
              }
              <button class="btn btn-danger btn-sm" type="button" data-del-comment="${esc(c.id)}">Excluir</button>
            </div>
          </article>
        `;
      })
      .join('');

    wrap.querySelectorAll('[data-mod-comment]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.modComment;
        const status = btn.dataset.modStatus;
        const { res, data } = await api(`/api/admin/comentarios/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        });
        if (res.ok && data.ok) {
          toast(
            status === 'aprovado'
              ? 'Comentário aprovado e publicado na reportagem!'
              : 'Comentário rejeitado.',
            'success'
          );
          loadOverview(true);
        } else {
          toast(data.error || 'Erro ao moderar comentário.', 'error');
        }
      });
    });

    wrap.querySelectorAll('[data-del-comment]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.comentarios.find((x) => x.id === btn.dataset.delComment);
        if (!item) return;
        askConfirm('Excluir comentário', `Excluir permanentemente o comentário de ${item.nome}?`, async () => {
          const { res } = await api(`/api/admin/comentarios/${encodeURIComponent(item.id)}`, {
            method: 'DELETE',
          });
          if (res.ok) {
            toast('Comentário excluído.', 'success');
            loadOverview(true);
          } else {
            toast('Não foi possível excluir.', 'error');
          }
        });
      });
    });
  }

  // --- Render: Enquete ---
  function renderEnquetePanel() {
    const poll = state.enquete;
    const statusEl = document.getElementById('poll-current-status');
    const toggleBtn = document.getElementById('btn-poll-toggle');

    if (poll) {
      statusEl.innerHTML = `<span class="status-pill ${poll.ativa ? 'is-ok' : 'is-muted'}">${poll.ativa ? 'Ativa no site' : 'Pausada'}</span> · ${poll.totalVotos} voto(s) no total`;
      toggleBtn.textContent = poll.ativa ? 'Pausar enquete' : 'Reativar enquete';
      document.getElementById('poll-current-title').textContent = poll.pergunta || 'Sem pergunta';
      document.getElementById('poll-current-bars').innerHTML = renderPollBarsHtml(poll);
    }

    const histWrap = document.getElementById('poll-history-list');
    if (!state.enquetesHistorico.length) {
      histWrap.innerHTML = '<div class="empty-state">Nenhuma enquete encerrada ainda.</div>';
    } else {
      histWrap.innerHTML = state.enquetesHistorico
        .map(
          (h) => `
          <div style="border:1px solid var(--marca-borda);background:var(--marca-painel);padding:1rem;display:grid;gap:0.75rem">
            <div class="toolbar">
              <div>
                <strong>${esc(h.pergunta)}</strong>
                <div class="field-hint">Encerrada em ${formatDateTime(h.encerradaEm)} · ${h.totalVotos} voto(s)</div>
              </div>
              <button class="btn btn-danger btn-sm" type="button" data-del-hist="${esc(h.id)}">Remover</button>
            </div>
            <div class="poll-bar-list">${renderPollBarsHtml(h)}</div>
          </div>
        `
        )
        .join('');

      histWrap.querySelectorAll('[data-del-hist]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const { res } = await api(
            `/api/admin/enquete/historico/${encodeURIComponent(btn.dataset.delHist)}`,
            { method: 'DELETE' }
          );
          if (res.ok) {
            toast('Registro removido do histórico.', 'success');
            loadOverview(true);
          }
        });
      });
    }
  }

  function resetPollOptionBuilder(defaults = ['', '']) {
    const wrap = document.getElementById('poll-options-builder');
    wrap.innerHTML = '';
    defaults.forEach((val) => addPollOptionRow(val));
  }

  function addPollOptionRow(value = '') {
    const wrap = document.getElementById('poll-options-builder');
    if (wrap.children.length >= 10) {
      toast('Máximo de 10 opções por enquete.', 'error');
      return;
    }
    const row = document.createElement('div');
    row.className = 'option-editor-row';
    row.innerHTML = `
      <input class="input poll-opt-input" type="text" required placeholder="Texto da opção" value="${esc(value)}">
      <button class="btn btn-ghost btn-sm" type="button" aria-label="Remover opção">✕</button>
    `;
    row.querySelector('button').addEventListener('click', () => {
      if (wrap.children.length <= 2) {
        toast('A enquete precisa de pelo menos 2 opções.', 'error');
        return;
      }
      row.remove();
    });
    wrap.appendChild(row);
  }

  // --- Site Config Form ---
  function populateSiteConfigForm() {
    const c = state.siteConfig;
    if (!c) return;
    const logoUrl = c.identidade?.logoUrl || '/assets/emblema.jpg';
    const logoInput = document.getElementById('cfg-logo-url');
    const logoPreview = document.getElementById('cfg-logo-preview');
    const loginEmblem = document.querySelector('.login-brand img');
    if (logoInput) logoInput.value = logoUrl;
    if (logoPreview) logoPreview.src = logoUrl;
    if (loginEmblem) loginEmblem.src = logoUrl;
    document.getElementById('cfg-hero-eyebrow').value = c.hero?.eyebrow || '';
    document.getElementById('cfg-hero-titulo').value = c.hero?.titulo || '';
    document.getElementById('cfg-hero-subtitulo').value = c.hero?.subtitulo || '';
    document.getElementById('cfg-ticker').value = (c.ticker || []).join(', ');
    document.getElementById('cfg-manifesto-sub').value = c.manifesto?.subtitulo || '';
    document.getElementById('cfg-manifesto-p1').value = c.manifesto?.paragrafo1 || '';
    document.getElementById('cfg-manifesto-p2').value = c.manifesto?.paragrafo2 || '';
    document.getElementById('cfg-manifesto-quote').value = c.manifesto?.citacao || '';
    document.getElementById('cfg-manifesto-pdf').value = c.manifesto?.pdfUrl || '';
    document.getElementById('cfg-pix-chave').value = c.apoio?.chavePix || '';
    document.getElementById('cfg-pix-recebedor').value = c.apoio?.recebedor || '';
    document.getElementById('cfg-pix-desc').value = c.apoio?.descricao || '';
    document.getElementById('cfg-alistamento-aberto').checked = c.alistamento?.aberto !== false;
    document.getElementById('cfg-alistamento-titulo').value = c.alistamento?.titulo || '';
    document.getElementById('cfg-alistamento-sub').value = c.alistamento?.subtitulo || '';
    document.getElementById('cfg-telegram-url').value = c.redes?.telegramUrl || '';
    document.getElementById('cfg-instagram-url').value = c.redes?.instagramUrl || '';
  }

  // --- Event Listeners ---
  document.getElementById('btn-logout').addEventListener('click', async () => {
    await api('/api/admin/logout', { method: 'POST' });
    showLogin();
    toast('Sessão encerrada.');
  });

  document.getElementById('mobile-menu-btn').addEventListener('click', () => {
    setSidebarOpen(!sidebar.classList.contains('is-open'));
  });
  const sidebarCloseBtn = document.getElementById('sidebar-close-btn');
  if (sidebarCloseBtn) {
    sidebarCloseBtn.addEventListener('click', () => setSidebarOpen(false));
  }
  sidebarBackdrop.addEventListener('click', () => setSidebarOpen(false));

  document.querySelectorAll('.nav-item[data-tab], .bottom-nav-btn[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  const bottomMoreBtn = document.getElementById('bottom-more-btn');
  if (bottomMoreBtn) {
    bottomMoreBtn.addEventListener('click', () => {
      setSidebarOpen(!sidebar.classList.contains('is-open'));
    });
  }
  document.querySelectorAll('[data-go-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.goTab));
  });

  document.getElementById('btn-refresh').addEventListener('click', () => loadOverview(false));
  document.getElementById('btn-quick-news').addEventListener('click', () => {
    switchTab('noticias');
    openNewsModal(null);
  });
  document.getElementById('btn-new-news').addEventListener('click', () => openNewsModal(null));

  // Filters
  document.getElementById('filter-alistamento-search').addEventListener('input', renderAlistamentosTable);
  document.getElementById('filter-alistamento-status').addEventListener('change', renderAlistamentosTable);

  // Alistamento actions
  document.getElementById('btn-add-alistamento').addEventListener('click', () => {
    document.getElementById('alistamento-modal-title').textContent = 'Adicionar contato';
    document.getElementById('am-id').value = '';
    document.getElementById('am-email').value = '';
    document.getElementById('am-email').disabled = false;
    document.getElementById('am-whatsapp').value = '';
    document.getElementById('am-status').value = 'novo';
    document.getElementById('am-nucleo').value = '';
    document.getElementById('am-notas').value = '';
    openModal('alistamento-modal');
  });

  document.getElementById('alistamento-modal-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('am-id').value;
    const payload = {
      email: document.getElementById('am-email').value.trim(),
      whatsapp: document.getElementById('am-whatsapp').value.trim(),
      status: document.getElementById('am-status').value,
      nucleo: document.getElementById('am-nucleo').value.trim(),
      notas: document.getElementById('am-notas').value.trim(),
    };

    const { res, data } = id
      ? await api(`/api/admin/alistamentos/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
      : await api('/api/admin/alistamentos', {
          method: 'POST',
          body: JSON.stringify(payload),
        });

    if (!res.ok || !data.ok) {
      toast(data.error || 'Erro ao salvar contato.', 'error');
      return;
    }
    closeModal('alistamento-modal');
    toast(id ? 'Contato atualizado!' : 'Contato adicionado!', 'success');
    loadOverview(true);
  });

  document.getElementById('btn-export-csv').addEventListener('click', exportAlistamentosCsv);
  document.getElementById('btn-export-csv-sys').addEventListener('click', exportAlistamentosCsv);

  document.getElementById('btn-copy-emails').addEventListener('click', async () => {
    const emails = getFilteredAlistamentos().map((a) => a.email).join(', ');
    if (!emails) {
      toast('Nenhum e-mail para copiar.', 'error');
      return;
    }
    try {
      await navigator.clipboard.writeText(emails);
      toast('E-mails copiados para a área de transferência!', 'success');
    } catch {
      toast('Não foi possível copiar automaticamente.', 'error');
    }
  });

  // News Filters & Pagination
  document.getElementById('filter-noticia-search')?.addEventListener('input', () => {
    noticiasPage = 1;
    renderNoticiasList();
  });
  document.getElementById('filter-noticia-status')?.addEventListener('change', () => {
    noticiasPage = 1;
    renderNoticiasList();
  });
  document.getElementById('noticias-page-size')?.addEventListener('change', (e) => {
    const val = Number(e.target.value);
    noticiasPageSize = Number.isFinite(val) && val > 0 ? val : 5;
    noticiasPage = 1;
    renderNoticiasList();
  });

  // Comment Moderation Filters
  document.getElementById('filter-comentario-search')?.addEventListener('input', renderComentariosList);
  document.getElementById('filter-comentario-status')?.addEventListener('change', renderComentariosList);

  // News Modal
  document.getElementById('nm-tipo').addEventListener('change', syncNewsModalTypeUI);

  document.getElementById('nm-titulo').addEventListener('input', () => {
    if (!nmSlugTouched) {
      document.getElementById('nm-slug').value = slugifyClient(document.getElementById('nm-titulo').value);
    }
    updateSlugPreview();
  });

  document.getElementById('nm-slug').addEventListener('input', () => {
    nmSlugTouched = true;
    updateSlugPreview();
  });

  document.getElementById('nm-tab-write').addEventListener('click', () => setNewsEditorMode('write'));
  document.getElementById('nm-tab-preview').addEventListener('click', () => setNewsEditorMode('preview'));
  document.getElementById('nm-analise-tab-write').addEventListener('click', () => setAnaliseEditorMode('write'));
  document.getElementById('nm-analise-tab-preview').addEventListener('click', () => setAnaliseEditorMode('preview'));
  document.getElementById('btn-add-fonte').addEventListener('click', () => addFonteRow('', ''));

  function insertIntoTextarea(targetId, before, after = '', placeholder = '') {
    const ta = document.getElementById(targetId || 'nm-conteudo');
    if (!ta) return;
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? ta.value.length;
    const selected = ta.value.slice(start, end) || placeholder;
    const replacement = `${before}${selected}${after}`;
    ta.setRangeText(replacement, start, end, 'select');
    ta.focus();
  }

  document.querySelectorAll('[data-md]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.md;
      const targetId = btn.dataset.mdTarget || 'nm-conteudo';
      if (action === 'h2') insertIntoTextarea(targetId, '\n## ', '\n', 'Subtítulo');
      else if (action === 'h3') insertIntoTextarea(targetId, '\n### ', '\n', 'Seção');
      else if (action === 'bold') insertIntoTextarea(targetId, '**', '**', 'texto em negrito');
      else if (action === 'italic') insertIntoTextarea(targetId, '*', '*', 'texto em itálico');
      else if (action === 'quote') insertIntoTextarea(targetId, '\n> ', '\n', 'Citação em destaque');
      else if (action === 'list') insertIntoTextarea(targetId, '\n- ', '\n', 'Item da lista');
      else if (action === 'link') {
        const url = window.prompt('Endereço do link (https://... ou /...):', 'https://');
        if (!url) return;
        insertIntoTextarea(targetId, '[', `](${url.trim()})`, 'texto do link');
      }
    });
  });

  document.getElementById('nm-btn-inline-img').addEventListener('click', () => {
    document.getElementById('nm-inline-img-file').click();
  });

  document.getElementById('nm-inline-img-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      const { res, data } = await api('/api/admin/upload', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      if (res.ok && data.url) {
        insertIntoTextarea('nm-conteudo', `\n![Descrição da imagem](${data.url})\n`, '', '');
        toast('Imagem inserida no corpo da reportagem!', 'success');
      } else {
        toast(data.error || 'Erro ao enviar imagem.', 'error');
      }
    } catch {
      toast('Falha ao ler imagem.', 'error');
    } finally {
      e.target.value = '';
    }
  });

  document.getElementById('nm-imagem').addEventListener('input', updatePresetSelection);
  document.querySelectorAll('[data-preset-img]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('nm-imagem').value = btn.dataset.presetImg;
      updatePresetSelection();
    });
  });

  document.getElementById('nm-imagem-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      const { res, data } = await api('/api/admin/upload', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      if (res.ok && data.url) {
        document.getElementById('nm-imagem').value = data.url;
        updatePresetSelection();
        toast('Imagem enviada com sucesso!', 'success');
      } else {
        toast(data.error || 'Erro ao enviar imagem.', 'error');
      }
    } catch {
      toast('Falha ao ler arquivo.', 'error');
    }
  });

  document.getElementById('noticia-modal-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('nm-id').value;
    const tipo = document.getElementById('nm-tipo').value;
    const dateVal = document.getElementById('nm-data').value;
    const payload = {
      tipo,
      titulo: document.getElementById('nm-titulo').value.trim(),
      subtitulo: document.getElementById('nm-subtitulo').value.trim(),
      categoria: document.getElementById('nm-categoria').value.trim() || 'Reportagem',
      autor: document.getElementById('nm-autor').value.trim() || 'Redação Exército Comuna',
      slug: document.getElementById('nm-slug').value.trim(),
      resumo: document.getElementById('nm-resumo').value.trim(),
      conteudo: document.getElementById('nm-conteudo').value.trim(),
      analiseEditorial: document.getElementById('nm-analise').value.trim(),
      fontes: collectFontesFromForm(),
      status: document.getElementById('nm-status').value,
      publicadaEm: dateVal ? `${dateVal}T12:00:00.000Z` : new Date().toISOString(),
      link: tipo === 'externa' ? document.getElementById('nm-link').value.trim() : '',
      imagem: document.getElementById('nm-imagem').value.trim(),
    };

    const { res, data } = id
      ? await api(`/api/admin/noticias/${encodeURIComponent(id)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
      : await api('/api/admin/noticias', {
          method: 'POST',
          body: JSON.stringify(payload),
        });

    if (!res.ok || !data.ok) {
      toast(data.error || 'Erro ao salvar publicação.', 'error');
      return;
    }
    closeModal('noticia-modal');
    toast(id ? 'Publicação atualizada!' : 'Publicação salva!', 'success');
    loadOverview(true);
  });

  // Poll actions
  document.getElementById('btn-add-poll-option').addEventListener('click', () => addPollOptionRow(''));

  document.getElementById('poll-create-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pergunta = document.getElementById('poll-new-question').value.trim();
    const opcoes = Array.from(document.querySelectorAll('.poll-opt-input'))
      .map((el) => el.value.trim())
      .filter(Boolean);

    if (!pergunta || opcoes.length < 2) {
      toast('Informe a pergunta e pelo menos 2 opções.', 'error');
      return;
    }

    const { res, data } = await api('/api/admin/enquete', {
      method: 'POST',
      body: JSON.stringify({ ativa: true, pergunta, opcoes }),
    });
    if (!res.ok || !data.ok) {
      toast(data.error || 'Erro ao publicar enquete.', 'error');
      return;
    }
    e.target.reset();
    resetPollOptionBuilder(['', '']);
    toast('Nova enquete publicada no site!', 'success');
    loadOverview(true);
  });

  document.getElementById('btn-poll-toggle').addEventListener('click', async () => {
    const { res, data } = await api('/api/admin/enquete/toggle', { method: 'POST' });
    if (res.ok) {
      toast(data.ativa ? 'Enquete reativada!' : 'Enquete pausada.', 'success');
      loadOverview(true);
    }
  });

  document.getElementById('btn-poll-reset').addEventListener('click', () => {
    askConfirm('Zerar votos da enquete', 'Todos os votos da enquete atual serão zerados e os visitantes poderão votar novamente. Continuar?', async () => {
      const { res } = await api('/api/admin/enquete/reset', { method: 'POST' });
      if (res.ok) {
        toast('Votos zerados.', 'success');
        loadOverview(true);
      }
    });
  });

  // Site Config — Logo do projeto
  const cfgLogoUrl = document.getElementById('cfg-logo-url');
  const cfgLogoPreview = document.getElementById('cfg-logo-preview');
  const cfgLogoFile = document.getElementById('cfg-logo-file');
  const btnResetLogo = document.getElementById('btn-reset-logo');

  function applyAdminLogoPreview(url) {
    const finalUrl = (url || '').trim() || '/assets/emblema.jpg';
    if (cfgLogoPreview) cfgLogoPreview.src = finalUrl;
    const loginBrandImg = document.querySelector('.login-brand img');
    if (loginBrandImg) loginBrandImg.src = finalUrl;
    const favicon = document.querySelector('link[rel="icon"]');
    if (favicon) favicon.href = finalUrl;
  }

  if (cfgLogoUrl) {
    cfgLogoUrl.addEventListener('input', () => {
      applyAdminLogoPreview(cfgLogoUrl.value);
    });
  }

  if (cfgLogoFile) {
    cfgLogoFile.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await fileToDataUrl(file);
        const { res, data } = await api('/api/admin/upload', {
          method: 'POST',
          body: JSON.stringify({ dataUrl }),
        });
        if (res.ok && data.url) {
          if (cfgLogoUrl) cfgLogoUrl.value = data.url;
          applyAdminLogoPreview(data.url);
          toast('Logo enviada! Clique em Salvar alterações para publicar.', 'success');
        } else {
          toast(data.error || 'Erro no upload da logo.', 'error');
        }
      } catch {
        toast('Falha ao ler arquivo da logo.', 'error');
      } finally {
        e.target.value = '';
      }
    });
  }

  if (btnResetLogo) {
    btnResetLogo.addEventListener('click', () => {
      const def = '/assets/emblema.jpg';
      if (cfgLogoUrl) cfgLogoUrl.value = def;
      applyAdminLogoPreview(def);
      toast('Logo restaurada para o padrão. Clique em Salvar alterações para aplicar.', 'info');
    });
  }

  // Site Config
  document.getElementById('cfg-manifesto-pdf-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      const { res, data } = await api('/api/admin/upload', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      if (res.ok && data.url) {
        document.getElementById('cfg-manifesto-pdf').value = data.url;
        toast('PDF enviado! Clique em Salvar alterações para aplicar.', 'success');
      } else {
        toast(data.error || 'Erro no upload do PDF.', 'error');
      }
    } catch {
      toast('Falha ao ler PDF.', 'error');
    }
  });

  document.getElementById('site-config-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ticker = document
      .getElementById('cfg-ticker')
      .value.split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const logoUrl = (document.getElementById('cfg-logo-url')?.value || '').trim() || '/assets/emblema.jpg';

    const payload = {
      identidade: {
        logoUrl,
      },
      hero: {
        eyebrow: document.getElementById('cfg-hero-eyebrow').value.trim(),
        titulo: document.getElementById('cfg-hero-titulo').value.trim(),
        subtitulo: document.getElementById('cfg-hero-subtitulo').value.trim(),
      },
      ticker,
      manifesto: {
        subtitulo: document.getElementById('cfg-manifesto-sub').value.trim(),
        paragrafo1: document.getElementById('cfg-manifesto-p1').value.trim(),
        paragrafo2: document.getElementById('cfg-manifesto-p2').value.trim(),
        citacao: document.getElementById('cfg-manifesto-quote').value.trim(),
        pdfUrl: document.getElementById('cfg-manifesto-pdf').value.trim(),
      },
      apoio: {
        chavePix: document.getElementById('cfg-pix-chave').value.trim(),
        recebedor: document.getElementById('cfg-pix-recebedor').value.trim(),
        descricao: document.getElementById('cfg-pix-desc').value.trim(),
      },
      alistamento: {
        aberto: document.getElementById('cfg-alistamento-aberto').checked,
        titulo: document.getElementById('cfg-alistamento-titulo').value.trim(),
        subtitulo: document.getElementById('cfg-alistamento-sub').value.trim(),
      },
      redes: {
        telegramUrl: document.getElementById('cfg-telegram-url').value.trim(),
        instagramUrl: document.getElementById('cfg-instagram-url').value.trim(),
      },
    };

    const { res, data } = await api('/api/admin/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    if (!res.ok || !data.ok) {
      toast(data.error || 'Erro ao salvar configurações.', 'error');
      return;
    }
    applyAdminLogoPreview(data.siteConfig?.identidade?.logoUrl || logoUrl);
    toast('Configurações do site salvas e aplicadas!', 'success');
    loadOverview(true);
  });

  // Google OAuth settings handlers
  const btnCopyRedirect = document.getElementById('btn-copy-redirect');
  if (btnCopyRedirect) {
    btnCopyRedirect.addEventListener('click', async () => {
      const val = document.getElementById('oauth-redirect-uri')?.value || '';
      if (!val) return;
      try {
        await navigator.clipboard.writeText(val);
        toast('URI de redirecionamento copiada!', 'success');
      } catch {
        toast('Selecione e copie a URI manualmente.', 'error');
      }
    });
  }

  // API Keys handlers
  const apiKeyForm = document.getElementById('api-key-form');
  if (apiKeyForm) {
    apiKeyForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nomeInput = document.getElementById('api-key-nome');
      const submitBtn = document.getElementById('btn-create-api-key');
      const nome = (nomeInput?.value || '').trim();
      if (!nome) {
        toast('Informe um nome para identificar a chave de API.', 'error');
        return;
      }

      if (submitBtn) submitBtn.disabled = true;
      try {
        const { res, data } = await api('/api/admin/api-keys', {
          method: 'POST',
          body: JSON.stringify({ nome }),
        });
        if (!res.ok || !data.ok || !data.token) {
          toast(data.error || 'Erro ao gerar chave de API.', 'error');
          return;
        }

        if (nomeInput) nomeInput.value = '';
        const tokenInput = document.getElementById('api-key-created-token');
        const createdBox = document.getElementById('api-key-created-box');
        if (tokenInput) tokenInput.value = data.token;
        if (createdBox) createdBox.hidden = false;
        toast('Chave de API gerada! Copie e guarde em local seguro.', 'success');
        loadOverview(true);
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  const btnCopyApiKey = document.getElementById('btn-copy-api-key');
  if (btnCopyApiKey) {
    btnCopyApiKey.addEventListener('click', async () => {
      const tokenInput = document.getElementById('api-key-created-token');
      const val = tokenInput?.value || '';
      if (!val) return;
      try {
        await navigator.clipboard.writeText(val);
        toast('Chave de API copiada!', 'success');
      } catch {
        try {
          tokenInput.select();
          document.execCommand('copy');
          toast('Chave de API copiada!', 'success');
        } catch {
          toast('Selecione e copie a chave manualmente.', 'error');
        }
      }
    });
  }

  // User Management handlers
  document.getElementById('filter-usuario-search')?.addEventListener('input', renderUsuariosTable);
  document.getElementById('filter-usuario-status')?.addEventListener('change', renderUsuariosTable);

  document.getElementById('btn-add-usuario')?.addEventListener('click', () => {
    document.getElementById('usuario-modal-title').textContent = 'Adicionar usuário';
    document.getElementById('um-original-email').value = '';
    document.getElementById('um-email').value = '';
    document.getElementById('um-email').disabled = false;
    document.getElementById('um-nome').value = '';
    document.getElementById('um-cargo').value = 'Administrador';
    openModal('usuario-modal');
  });

  document.getElementById('usuario-modal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const originalEmail = document.getElementById('um-original-email').value.trim().toLowerCase();
    const email = document.getElementById('um-email').value.trim().toLowerCase();
    const nome = document.getElementById('um-nome').value.trim();
    const cargo = document.getElementById('um-cargo').value.trim() || 'Administrador';

    const { res, data } = originalEmail
      ? await api(`/api/admin/usuarios/${encodeURIComponent(originalEmail)}`, {
          method: 'PATCH',
          body: JSON.stringify({ nome, cargo }),
        })
      : await api('/api/admin/usuarios', {
          method: 'POST',
          body: JSON.stringify({ email, nome, cargo }),
        });

    if (!res.ok || !data.ok) {
      toast(data.error || 'Erro ao salvar usuário.', 'error');
      return;
    }
    closeModal('usuario-modal');
    toast(originalEmail ? 'Usuário atualizado!' : 'Usuário autorizado com sucesso!', 'success');
    loadOverview(true);
  });

  // Modal close handlers
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll('.modal-overlay').forEach((overlay) => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal(overlay.id);
    });
  });
  document.getElementById('confirm-modal-ok').addEventListener('click', async () => {
    const fn = confirmCallback;
    confirmCallback = null;
    closeModal('confirm-modal');
    if (typeof fn === 'function') await fn();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      ['alistamento-modal', 'noticia-modal', 'usuario-modal', 'confirm-modal'].forEach(closeModal);
      setSidebarOpen(false);
    }
  });

  // --- Boot ---
  function handleOAuthQueryError() {
    const params = new URLSearchParams(window.location.search);
    const err = params.get('auth_error');
    if (!err) return;
    const email = params.get('email') || '';
    const detail = params.get('detail') || '';
    const errEl = document.getElementById('login-error');
    const messages = {
      unauthorized_email: email
        ? `A conta Google ${email} não tem permissão para acessar este painel.`
        : 'Esta conta Google não tem permissão para acessar este painel.',
      google_not_configured:
        'Google OAuth ainda não foi configurado nas variáveis de ambiente da Discloud.',
      oauth_unverified: 'O e-mail da conta Google precisa estar verificado.',
      oauth_state_invalid: 'Sessão de login expirada. Clique em "Entrar com Google" novamente.',
      oauth_token_failed: `Falha ao validar credenciais com o Google${detail ? ` (${detail})` : ''}. Verifique Client ID, Client Secret e URI de redirecionamento.`,
      oauth_failed: `Login com Google não concluído${detail ? ` (${detail})` : ''}. Tente novamente.`,
    };
    if (errEl) {
      errEl.textContent = messages[err] || 'Não foi possível concluir o login com Google.';
      errEl.hidden = false;
    }
    window.history.replaceState({}, '', '/admin');
  }

  resetPollOptionBuilder(['', '']);
  (async () => {
    handleOAuthQueryError();
    api('/api/site-config')
      .then(({ res, data }) => {
        if (res.ok && data?.config?.identidade?.logoUrl) {
          applyAdminLogoPreview(data.config.identidade.logoUrl);
        }
      })
      .catch(() => {});
    const { res, data } = await api('/api/admin/session');
    if (res.ok) {
      state.oauth = {
        googleEnabled: Boolean(data.googleEnabled),
        redirectUri: data.redirectUri || '',
        allowedEmails: data.allowedEmails || [],
      };
      const googleBtn = document.getElementById('btn-google-login');
      const setupHint = document.getElementById('google-setup-hint');
      if (googleBtn && setupHint) {
        if (!data.googleEnabled) {
          googleBtn.classList.add('is-disabled');
          googleBtn.setAttribute('aria-disabled', 'true');
          setupHint.hidden = false;
        } else {
          googleBtn.classList.remove('is-disabled');
          googleBtn.removeAttribute('aria-disabled');
          setupHint.hidden = true;
        }
      }
      if (data.authenticated) {
        renderSessionUser(data.user);
        showShell();
        await loadOverview(true);
        return;
      }
    }
    showLogin();
  })();
})();
