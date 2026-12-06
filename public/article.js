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
})();
