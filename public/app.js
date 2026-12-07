'use strict';

(() => {
  const VOTER_STORAGE_KEY = 'epan-votante';
  const PIX_KEY = 'exercitocomuna@gmail.com';
  const FALLBACK_NEWS_IMAGES = [
    '/assets/news-fallback-1.png',
    '/assets/news-fallback-2.png',
    '/assets/news-fallback-3.png',
  ];

  // --- Utilities ---
  function getVoterKey() {
    try {
      let key = localStorage.getItem(VOTER_STORAGE_KEY);
      if (!key) {
        key =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `v-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
        localStorage.setItem(VOTER_STORAGE_KEY, key);
      }
      return key;
    } catch {
      return `v-${Date.now()}`;
    }
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDatePtBr(isoString) {
    try {
      const date = new Date(isoString);
      if (Number.isNaN(date.getTime())) return '';
      return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      }).format(date);
    } catch {
      return '';
    }
  }

  // --- Mobile Navigation ---
  const menuToggle = document.getElementById('menu-toggle');
  const mobileMenu = document.getElementById('menu-mobile');
  const iconOpen = document.getElementById('icon-menu-open');
  const iconClose = document.getElementById('icon-menu-close');

  function setMenuOpen(open) {
    if (!menuToggle || !mobileMenu) return;
    mobileMenu.hidden = !open;
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
    if (iconOpen) iconOpen.hidden = open;
    if (iconClose) iconClose.hidden = !open;
  }

  if (menuToggle && mobileMenu) {
    menuToggle.addEventListener('click', () => {
      setMenuOpen(mobileMenu.hidden);
    });

    mobileMenu.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => setMenuOpen(false));
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !mobileMenu.hidden) {
        setMenuOpen(false);
        menuToggle.focus();
      }
    });
  }

  // --- Enlistment Counter & Form ---
  const counterEl = document.getElementById('alistamentos-contador');
  const alistarForm = document.getElementById('form-alistar');
  const emailInput = document.getElementById('email');
  const whatsappInput = document.getElementById('whatsapp');
  const submitBtn = document.getElementById('btn-alistar-submit');
  const formFeedback = document.getElementById('alistar-feedback');

  function renderEnlistmentCount(count) {
    if (!counterEl) return;
    if (count <= 0) {
      counterEl.textContent = 'Ainda não há alistamentos — seja o primeiro a se alistar.';
    } else if (count === 1) {
      counterEl.textContent = '1 companheiro ou companheira já alistado.';
    } else {
      counterEl.textContent = `${count} companheiros e companheiras já alistados.`;
    }
  }

  async function loadEnlistmentCount() {
    try {
      const res = await fetch('/api/alistamentos/count');
      if (!res.ok) return;
      const data = await res.json();
      if (typeof data.count === 'number') {
        renderEnlistmentCount(data.count);
      }
    } catch {
      // Keep default copy if offline
    }
  }

  if (whatsappInput) {
    whatsappInput.addEventListener('input', () => {
      const digits = whatsappInput.value.replace(/\D/g, '').slice(0, 11);
      if (digits.length <= 2) {
        whatsappInput.value = digits.length ? `(${digits}` : '';
      } else if (digits.length <= 7) {
        whatsappInput.value = `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
      } else if (digits.length <= 10) {
        whatsappInput.value = `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
      } else {
        whatsappInput.value = `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
      }
    });
  }

  if (alistarForm && emailInput && whatsappInput && submitBtn && formFeedback) {
    alistarForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      formFeedback.textContent = '';

      const email = emailInput.value.trim();
      const whatsapp = whatsappInput.value.trim();

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        formFeedback.textContent = 'Informe um e-mail válido.';
        emailInput.focus();
        return;
      }

      if (whatsapp.replace(/\D/g, '').length < 10) {
        formFeedback.textContent = 'Informe seu WhatsApp com DDD (pelo menos 10 dígitos).';
        whatsappInput.focus();
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Enviando...';

      try {
        const res = await fetch('/api/alistamentos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, whatsapp }),
        });
        const data = await res.json();

        if (!res.ok || !data.ok) {
          formFeedback.textContent = data.error || 'Não foi possível concluir o alistamento.';
        } else {
          formFeedback.textContent = data.message || 'Alistamento confirmado!';
          if (typeof data.count === 'number') {
            renderEnlistmentCount(data.count);
          }
          alistarForm.reset();
        }
      } catch {
        formFeedback.textContent = 'Erro de conexão. Tente novamente em instantes.';
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Quero me alistar';
      }
    });
  }

  // --- PIX Copy Button ---
  const copyBtn = document.getElementById('btn-copiar-pix');
  const copyBtnText = document.getElementById('btn-copiar-pix-texto');
  const pixFeedback = document.getElementById('pix-feedback');
  let copyTimer = null;

  async function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }

  if (copyBtn && copyBtnText && pixFeedback) {
    copyBtn.addEventListener('click', async () => {
      try {
        await copyText(activePixKey);
        copyBtnText.textContent = 'Copiado!';
        pixFeedback.textContent = 'Chave copiada. Agora é só colar no app do seu banco.';
        if (copyTimer) clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
          copyBtnText.textContent = 'Copiar chave';
        }, 2500);
      } catch {
        pixFeedback.textContent = 'Não foi possível copiar automaticamente. Selecione a chave acima.';
      }
    });
  }

  // --- Live Poll ---
  const pollContainer = document.getElementById('enquete-container');
  const voterKey = getVoterKey();
  let isVoting = false;

  function renderPoll(data) {
    if (!pollContainer) return;

    if (!data || !data.ativa || !data.enquete) {
      pollContainer.innerHTML =
        '<div class="empty-box">Nenhuma enquete no ar agora. Assim que uma for aberta, ela aparece aqui.</div>';
      return;
    }

    const { pergunta, opcoes, totalVotos, votoDoUsuario } = data.enquete;
    const maxVotos = Math.max(0, ...opcoes.map((o) => o.votos));
    const leaders = maxVotos > 0 ? opcoes.filter((o) => o.votos === maxVotos) : [];
    const isTie = leaders.length > 1;

    let statusText = 'Escolha uma opção. Você só pode votar uma vez.';
    if (votoDoUsuario) {
      const chosen = opcoes.find((o) => o.id === votoDoUsuario);
      statusText = chosen
        ? `Voto registrado em “${chosen.texto}”. Você não pode votar de novo.`
        : 'Seu voto já foi registrado nesta enquete.';
    } else if (totalVotos === 0) {
      statusText = 'Nenhum voto ainda. Seja o primeiro a votar.';
    }

    const optionsHtml = opcoes
      .map((opt) => {
        const pct = totalVotos > 0 ? Math.round((opt.votos / totalVotos) * 100) : 0;
        const isLeader = maxVotos > 0 && opt.votos === maxVotos;
        const isUserVote = votoDoUsuario === opt.id;
        const votesLabel = opt.votos === 1 ? '1 voto' : `${opt.votos} votos`;

        const badges = [];
        if (isUserVote) {
          badges.push('<span class="poll-badge poll-badge-user">✓ Seu voto</span>');
        }
        if (isLeader) {
          badges.push(
            `<span class="poll-badge poll-badge-leader">${isTie ? 'Empate' : 'Na frente'}</span>`
          );
        }

        return `
          <button
            type="button"
            class="poll-option ${isLeader ? 'is-leader' : ''}"
            data-option-id="${escapeHtml(opt.id)}"
            ${votoDoUsuario || isVoting ? 'disabled' : ''}
          >
            <span class="poll-bar" style="width: ${pct}%" aria-hidden="true"></span>
            <span class="poll-option-left">
              <span>${escapeHtml(opt.texto)}</span>
              ${badges.join('')}
            </span>
            <span class="poll-option-right">
              <span class="poll-percent">${pct}%</span>
              <span class="poll-votes-label">${votesLabel}</span>
            </span>
          </button>
        `;
      })
      .join('');

    const totalLabel =
      totalVotos === 1
        ? 'voto no total · Resultado atualizado automaticamente.'
        : 'votos no total · Resultado atualizado automaticamente.';

    pollContainer.innerHTML = `
      <div class="poll-card">
        <h3 class="poll-question">${escapeHtml(pergunta)}</h3>
        <p class="poll-status" role="status">${escapeHtml(statusText)}</p>
        <div class="poll-options">${optionsHtml}</div>
        <div class="poll-footer">
          <span class="poll-total-num">${totalVotos}</span>
          <span>${totalLabel}</span>
        </div>
      </div>
    `;

    if (!votoDoUsuario) {
      pollContainer.querySelectorAll('.poll-option').forEach((btn) => {
        btn.addEventListener('click', () => {
          const optionId = btn.getAttribute('data-option-id');
          if (optionId) submitVote(optionId);
        });
      });
    }
  }

  async function loadPoll() {
    try {
      const res = await fetch(`/api/enquete?votante=${encodeURIComponent(voterKey)}`);
      if (!res.ok) return;
      const data = await res.json();
      renderPoll(data);
    } catch {
      // Ignore transient polling failures
    }
  }

  async function submitVote(optionId) {
    if (isVoting) return;
    isVoting = true;
    try {
      const res = await fetch('/api/enquete/votar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ optionId, voterKey }),
      });
      const data = await res.json();
      if (data && typeof data.ativa !== 'undefined') {
        renderPoll(data);
      } else {
        await loadPoll();
      }
    } catch {
      // Keep current state
    } finally {
      isVoting = false;
    }
  }

  // --- News Carousel ---
  const noticiasContainer = document.getElementById('noticias-container');
  let newsTimer = null;

  const MAX_HOME_NEWS_SLIDES = 5;
  const MAX_SLIDE_SUMMARY_CHARS = 220;

  function truncateText(text, maxChars = MAX_SLIDE_SUMMARY_CHARS) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (clean.length <= maxChars) return clean;
    const sliced = clean.slice(0, maxChars);
    const lastSpace = sliced.lastIndexOf(' ');
    const cut = lastSpace > maxChars * 0.6 ? sliced.slice(0, lastSpace) : sliced;
    return `${cut.replace(/[.,;:!?-]+$/, '')}…`;
  }

  function renderNews(rawNoticias) {
    if (!noticiasContainer) return;

    const noticias = Array.isArray(rawNoticias)
      ? rawNoticias.slice(0, MAX_HOME_NEWS_SLIDES)
      : [];

    if (noticias.length === 0) {
      noticiasContainer.innerHTML =
        '<div class="empty-box">Nenhuma notícia publicada por enquanto. Acompanhe o movimento pelas redes sociais.</div>';
      return;
    }

    let currentIndex = 0;
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let isAutoplay = !prefersReducedMotion && noticias.length > 1;

    const slidesHtml = noticias
      .map((item, idx) => {
        const imgSrc =
          item.imagem && item.imagem.trim()
            ? item.imagem.trim()
            : FALLBACK_NEWS_IMAGES[idx % FALLBACK_NEWS_IMAGES.length];
        const dateLabel = formatDatePtBr(item.publicadaEm);
        const isAutoral = item.tipo !== 'externa' && Boolean(item.slug);
        const articleHref = isAutoral
          ? `/noticias/${encodeURIComponent(item.slug)}`
          : item.link && item.link.trim()
          ? item.link.trim()
          : '';
        const externalAttrs = isAutoral ? '' : ' target="_blank" rel="noopener noreferrer"';
        const shortSummary = truncateText(item.resumo, MAX_SLIDE_SUMMARY_CHARS);
        const footerLink = isAutoral
          ? `<a class="news-link" href="${escapeHtml(articleHref)}">Ler reportagem completa <span aria-hidden="true">→</span></a>`
          : articleHref
          ? `<a class="news-link" href="${escapeHtml(articleHref)}" target="_blank" rel="noopener noreferrer">Ler matéria completa <span aria-hidden="true">↗</span></a>`
          : '<span class="news-source">Publicado pelo movimento</span>';

        const mediaHtml = articleHref
          ? `<a class="news-media" href="${escapeHtml(articleHref)}"${externalAttrs}><img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(item.titulo)}" loading="lazy"></a>`
          : `<div class="news-media"><img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(item.titulo)}" loading="lazy"></div>`;

        const titleHtml = articleHref
          ? `<a href="${escapeHtml(articleHref)}"${externalAttrs}>${escapeHtml(item.titulo)}</a>`
          : escapeHtml(item.titulo);

        return `
          <div class="news-slide">
            <article class="news-card">
              ${dateLabel ? `<p class="news-date">${escapeHtml(dateLabel)}${isAutoral && item.categoria ? ` · ${escapeHtml(item.categoria)}` : ''}</p>` : ''}
              <h3 class="news-title">${titleHtml}</h3>
              <div class="linha-tracejada" aria-hidden="true"></div>
              <div class="news-content">
                ${mediaHtml}
                <p class="news-summary">${escapeHtml(shortSummary)}</p>
              </div>
              <div class="linha-tracejada" aria-hidden="true"></div>
              <div class="news-footer">${footerLink}</div>
            </article>
          </div>
        `;
      })
      .join('');

    const controlsHtml =
      noticias.length > 1
        ? `
          <div class="news-controls">
            <div class="news-buttons">
              <button type="button" id="news-prev" class="news-ctrl-btn" aria-label="Notícia anterior">←</button>
              <button type="button" id="news-next" class="news-ctrl-btn" aria-label="Próxima notícia">→</button>
              <button type="button" id="news-autoplay" class="news-ctrl-btn" aria-label="${isAutoplay ? 'Pausar rotação' : 'Retomar rotação'}">${isAutoplay ? '❚❚' : '▶'}</button>
            </div>
            <div class="news-dots" role="tablist" aria-label="Selecionar notícia">
              ${noticias
                .map(
                  (_, i) =>
                    `<button type="button" class="news-dot" data-index="${i}" aria-label="Ir para notícia ${i + 1}" aria-current="${i === 0 ? 'true' : 'false'}"></button>`
                )
                .join('')}
            </div>
            <a class="news-link" href="/noticias">Ver todas as notícias <span aria-hidden="true">→</span></a>
          </div>
        `
        : `<div class="news-controls"><a class="news-link" href="/noticias">Ver todas as notícias <span aria-hidden="true">→</span></a></div>`;

    noticiasContainer.innerHTML = `
      <div class="news-carousel" role="region" aria-roledescription="carousel" aria-label="Últimas notícias do movimento">
        <div class="news-viewport">
          <div id="news-track" class="news-track">${slidesHtml}</div>
        </div>
        ${controlsHtml}
      </div>
    `;

    if (noticias.length <= 1) return;

    const track = document.getElementById('news-track');
    const prevBtn = document.getElementById('news-prev');
    const nextBtn = document.getElementById('news-next');
    const autoBtn = document.getElementById('news-autoplay');
    const dots = Array.from(noticiasContainer.querySelectorAll('.news-dot'));
    const carousel = noticiasContainer.querySelector('.news-carousel');

    function goTo(index) {
      currentIndex = (index + noticias.length) % noticias.length;
      if (track) {
        track.style.transform = `translateX(-${currentIndex * 100}%)`;
      }
      dots.forEach((dot, idx) => {
        dot.setAttribute('aria-current', idx === currentIndex ? 'true' : 'false');
      });
    }

    function stopAutoplay() {
      if (newsTimer) {
        clearInterval(newsTimer);
        newsTimer = null;
      }
    }

    function startAutoplay() {
      stopAutoplay();
      if (!isAutoplay) return;
      newsTimer = setInterval(() => goTo(currentIndex + 1), 12000);
    }

    if (prevBtn) prevBtn.addEventListener('click', () => goTo(currentIndex - 1));
    if (nextBtn) nextBtn.addEventListener('click', () => goTo(currentIndex + 1));
    dots.forEach((dot) => {
      dot.addEventListener('click', () => {
        const idx = Number(dot.getAttribute('data-index'));
        if (!Number.isNaN(idx)) goTo(idx);
      });
    });

    if (autoBtn) {
      autoBtn.addEventListener('click', () => {
        isAutoplay = !isAutoplay;
        autoBtn.textContent = isAutoplay ? '❚❚' : '▶';
        autoBtn.setAttribute('aria-label', isAutoplay ? 'Pausar rotação' : 'Retomar rotação');
        if (isAutoplay) startAutoplay();
        else stopAutoplay();
      });
    }

    if (carousel) {
      carousel.addEventListener('mouseenter', stopAutoplay);
      carousel.addEventListener('mouseleave', startAutoplay);
    }

    startAutoplay();
  }

  async function loadNews() {
    try {
      const res = await fetch('/api/noticias');
      if (!res.ok) return;
      const data = await res.json();
      renderNews(data.noticias || []);
    } catch {
      // Keep empty state
    }
  }

  // --- Dynamic Site Config Sync ---
  let activePixKey = PIX_KEY;

  function applySiteConfig(cfg) {
    if (!cfg) return;
    if (cfg.identidade && cfg.identidade.logoUrl) {
      const emblem = document.querySelector('.hero-emblem');
      if (emblem) emblem.setAttribute('src', cfg.identidade.logoUrl);
      const favicon = document.querySelector('link[rel="icon"]');
      if (favicon) favicon.setAttribute('href', cfg.identidade.logoUrl);
    }
    if (cfg.hero) {
      const eyebrow = document.querySelector('.hero .eyebrow');
      const title = document.getElementById('hero-heading');
      const lead = document.querySelector('.hero-lead');
      const primaryBtn = document.querySelector('.hero-actions .btn-primary');
      const secondaryBtn = document.querySelector('.hero-actions .btn-outline');
      if (eyebrow && cfg.hero.eyebrow) eyebrow.textContent = cfg.hero.eyebrow;
      if (title && cfg.hero.titulo) title.textContent = cfg.hero.titulo;
      if (lead && cfg.hero.subtitulo) lead.textContent = cfg.hero.subtitulo;
      if (primaryBtn && cfg.hero.ctaPrimario) primaryBtn.textContent = cfg.hero.ctaPrimario;
      if (secondaryBtn && cfg.hero.ctaSecundario) secondaryBtn.textContent = cfg.hero.ctaSecundario;
    }
    if (Array.isArray(cfg.ticker) && cfg.ticker.length > 0) {
      const tickerList = document.querySelector('.ticker-list');
      if (tickerList) {
        tickerList.innerHTML = cfg.ticker.map((w) => `<li>${escapeHtml(w)}</li>`).join('');
      }
    }
    if (cfg.manifesto) {
      const sub = document.querySelector('.manifesto-subtitle');
      const ps = document.querySelectorAll('.manifesto-body > p');
      const quote = document.querySelector('.manifesto-quote');
      const pdfLink = document.getElementById('btn-baixar-manifesto');
      if (sub && cfg.manifesto.subtitulo) sub.textContent = cfg.manifesto.subtitulo;
      if (ps[0] && cfg.manifesto.paragrafo1) ps[0].textContent = cfg.manifesto.paragrafo1;
      if (ps[1] && cfg.manifesto.paragrafo2) ps[1].textContent = cfg.manifesto.paragrafo2;
      if (quote && cfg.manifesto.citacao) quote.textContent = cfg.manifesto.citacao;
      if (pdfLink && cfg.manifesto.pdfUrl) pdfLink.setAttribute('href', cfg.manifesto.pdfUrl);
    }
    if (cfg.apoio) {
      const desc = document.querySelector('.support-desc');
      const keyEl = document.getElementById('pix-key');
      const recEl = document.querySelector('.pix-recipient');
      if (desc && cfg.apoio.descricao) desc.textContent = cfg.apoio.descricao;
      if (keyEl && cfg.apoio.chavePix) {
        activePixKey = cfg.apoio.chavePix;
        keyEl.textContent = cfg.apoio.chavePix;
      }
      if (recEl && cfg.apoio.recebedor) recEl.textContent = `Recebedor: ${cfg.apoio.recebedor}`;
    }
    if (cfg.alistamento) {
      const h2 = document.getElementById('alistar-heading');
      const sub = document.querySelector('.alistar-subtitle');
      if (h2 && cfg.alistamento.titulo) h2.textContent = cfg.alistamento.titulo;
      if (sub && cfg.alistamento.subtitulo) sub.textContent = cfg.alistamento.subtitulo;
      if (alistarForm && submitBtn && formFeedback) {
        const closed = cfg.alistamento.aberto === false;
        emailInput.disabled = closed;
        whatsappInput.disabled = closed;
        submitBtn.disabled = closed;
        if (closed) {
          formFeedback.textContent = 'O alistamento está temporariamente pausado.';
        }
      }
    }
    if (cfg.redes) {
      if (cfg.redes.telegramUrl) {
        document.querySelectorAll('a[href*="t.me"]').forEach((a) => {
          a.setAttribute('href', cfg.redes.telegramUrl);
        });
      }
      if (cfg.redes.instagramUrl) {
        document.querySelectorAll('a[href*="instagram.com"]').forEach((a) => {
          a.setAttribute('href', cfg.redes.instagramUrl);
        });
      }
    }
  }

  async function loadSiteConfig() {
    try {
      const res = await fetch('/api/site-config');
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.config) applySiteConfig(data.config);
    } catch {
      // Keep static fallback HTML
    }
  }

  // --- Boot ---
  loadSiteConfig();
  loadEnlistmentCount();
  loadNews();
  loadPoll();
  setInterval(loadPoll, 20000);
})();
