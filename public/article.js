(() => {
  // Mobile menu toggle
  const menuToggle = document.getElementById('menu-toggle');
  const mobileMenu = document.getElementById('mobile-menu');
  const iconMenu = menuToggle?.querySelector('.icon-menu');
  const iconClose = menuToggle?.querySelector('.icon-close');

  function setMenuOpen(open) {
    if (!menuToggle || !mobileMenu) return;
    menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    menuToggle.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
    mobileMenu.hidden = !open;
    if (iconMenu) iconMenu.hidden = open;
    if (iconClose) iconClose.hidden = !open;
  }

  if (menuToggle && mobileMenu) {
    menuToggle.addEventListener('click', () => {
      const isOpen = menuToggle.getAttribute('aria-expanded') === 'true';
      setMenuOpen(!isOpen);
    });
    mobileMenu.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => setMenuOpen(false));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    });
  }

  // Copy link share button
  const copyBtn = document.getElementById('btn-copy-article-link');
  const feedback = document.getElementById('share-feedback');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const url = copyBtn.dataset.url || window.location.href;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(url);
        } else {
          const input = document.createElement('input');
          input.value = url;
          document.body.appendChild(input);
          input.select();
          document.execCommand('copy');
          input.remove();
        }
        if (feedback) feedback.textContent = 'Link da reportagem copiado!';
        const original = copyBtn.textContent;
        copyBtn.textContent = 'LINK COPIADO ✓';
        setTimeout(() => {
          copyBtn.textContent = original;
          if (feedback) feedback.textContent = '';
        }, 2600);
      } catch {
        if (feedback) feedback.textContent = 'Não foi possível copiar automaticamente.';
      }
    });
  }

  // Archive category filters
  const filterBtns = Array.from(document.querySelectorAll('[data-archive-filter]'));
  const cards = Array.from(document.querySelectorAll('[data-archive-category]'));
  if (filterBtns.length && cards.length) {
    filterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const selected = btn.dataset.archiveFilter;
        filterBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        cards.forEach((card) => {
          const cat = card.dataset.archiveCategory || '';
          const match = selected === 'todas' || cat === selected;
          card.hidden = !match;
        });
      });
    });
  }

  // Community comments form
  const commentForm = document.getElementById('comment-form');
  const commentTextarea = document.getElementById('comment-mensagem');
  const commentCharCount = document.getElementById('comment-char-count');
  const commentFeedback = document.getElementById('comment-feedback');
  const commentSubmitBtn = document.getElementById('comment-submit-btn');

  if (commentTextarea && commentCharCount) {
    const updateCount = () => {
      commentCharCount.textContent = `${commentTextarea.value.length}/1500`;
    };
    commentTextarea.addEventListener('input', updateCount);
    updateCount();
  }

  if (commentForm) {
    commentForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const slug = commentForm.dataset.slug || '';
      const nome = (document.getElementById('comment-nome')?.value || '').trim();
      const cidade = (document.getElementById('comment-cidade')?.value || '').trim();
      const mensagem = (commentTextarea?.value || '').trim();
      const website = (document.getElementById('comment-website')?.value || '').trim();

      if (!slug) return;
      if (nome.length < 2) {
        if (commentFeedback) {
          commentFeedback.classList.add('is-error');
          commentFeedback.textContent = 'Informe seu nome ou apelido (mínimo 2 caracteres).';
        }
        return;
      }
      if (mensagem.length < 5) {
        if (commentFeedback) {
          commentFeedback.classList.add('is-error');
          commentFeedback.textContent = 'Escreva um comentário com pelo menos 5 caracteres.';
        }
        return;
      }

      if (commentSubmitBtn) {
        commentSubmitBtn.disabled = true;
        commentSubmitBtn.textContent = 'ENVIANDO...';
      }
      if (commentFeedback) {
        commentFeedback.classList.remove('is-error');
        commentFeedback.textContent = '';
      }

      try {
        const res = await fetch(`/api/noticias/${encodeURIComponent(slug)}/comentarios`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nome, cidade, mensagem, website }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          commentForm.reset();
          if (commentCharCount) commentCharCount.textContent = '0/1500';
          if (commentFeedback) {
            commentFeedback.classList.remove('is-error');
            commentFeedback.textContent =
              data.message || 'Comentário enviado! Ele será publicado após aprovação da moderação.';
          }
        } else {
          if (commentFeedback) {
            commentFeedback.classList.add('is-error');
            commentFeedback.textContent = data.error || 'Não foi possível enviar seu comentário.';
          }
        }
      } catch {
        if (commentFeedback) {
          commentFeedback.classList.add('is-error');
          commentFeedback.textContent = 'Erro de conexão. Tente novamente em instantes.';
        }
      } finally {
        if (commentSubmitBtn) {
          commentSubmitBtn.disabled = false;
          commentSubmitBtn.textContent = 'ENVIAR COMENTÁRIO';
        }
      }
    });
  }
})();
