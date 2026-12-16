const { ipcRenderer } = require('electron');

if (location.origin === 'https://muse.ai' && process.isMainFrame) {
  let state = { kind: 'idle' };
  let host, button, notice, anchor;
  let dismiss;
  const labels = {
    available: 'Atualização disponível',
    installing: 'Preparando atualização…',
    checking: 'Buscando atualização…',
    current: 'Muse atualizado',
    offline: 'GitHub indisponível. Tente de novo.',
    failed: 'Não foi possível atualizar. Tente de novo.',
  };

  function ensureControl() {
    if (host?.isConnected) return;
    host = document.createElement('div');
    host.id = 'muse-desktop-update';
    Object.assign(host.style, { position: 'fixed', zIndex: '2147483646', overflow: 'visible' });
    const shadow = host.attachShadow({ mode: 'closed' });
    const styles = new CSSStyleSheet();
    styles.replaceSync(
      ':host{all:initial;color-scheme:dark}' +
      'button{display:grid;place-items:center;position:relative;padding:0;width:100%;height:100%;border-radius:50%;border:1px solid transparent;color:#e6f0ff;background:#142345;cursor:pointer}' +
      'button:hover{background:#253c68;border-color:#6cc8ee}button:focus-visible{outline:2px solid #71e1ff;outline-offset:2px}' +
      'button:disabled{cursor:wait}svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}' +
      '.available{color:#191200;background:#ffce46;border-color:#ffe38a;box-shadow:0 0 0 3px #ffce4630,0 0 18px #ffce4654}' +
      '.available:hover{color:#171100;background:#ffdd75;border-color:#fff0b6}.available .arrow{animation:bounce 1.1s ease-in-out infinite}' +
      '#notice{position:absolute;left:calc(100% + 9px);top:50%;transform:translateY(-50%);white-space:nowrap;background:#ffd550;color:#141005;padding:8px 12px;border:1px solid #ffe794;border-radius:8px;box-shadow:0 5px 18px #0007;font:700 13px/16px "Segoe UI",sans-serif;pointer-events:none}' +
      '.available+#notice,.failed+#notice{pointer-events:auto;cursor:pointer}' +
      '#notice::before{content:"";position:absolute;left:-4px;top:calc(50% - 4px);height:8px;width:8px;background:#ffd550;transform:rotate(45deg)}' +
      '@keyframes bounce{0%,100%{transform:translateY(-2px)}50%{transform:translateY(3px)}}' +
      '@media(prefers-reduced-motion:reduce){.available .arrow{animation:none}}'
    );
    shadow.adoptedStyleSheets = [styles];
    button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9"/><path class="arrow" d="M12 3v12m-4-4 4 4 4-4"/></svg>';
    button.addEventListener('click', event => {
      if (event.isTrusted) ipcRenderer.send('muse-update:click');
    });
    notice = document.createElement('span');
    notice.id = 'notice';
    notice.setAttribute('role', 'status');
    notice.addEventListener('click', event => {
      if (event.isTrusted && ['available', 'failed'].includes(state.kind)) ipcRenderer.send('muse-update:click');
    });
    shadow.append(button, notice);
    document.body.append(host);
    render();
  }

  function render() {
    if (!host) return;
    const label = labels[state.kind] || '';
    button.className = state.kind;
    button.disabled = state.kind === 'installing' || state.kind === 'checking';
    button.title = state.kind === 'available' ? 'Atualizar o Muse para ' + state.version : 'Buscar atualização do Muse';
    button.setAttribute('aria-label', button.title);
    notice.textContent = label;
    notice.hidden = !label;
    host.dataset.updateState = state.kind;
  }

  function position() {
    if (!document.body) return;
    const candidate = [...document.querySelectorAll('button, a, [role="button"]')].find(element => {
      const rect = element.getBoundingClientRect();
      if (rect.left > 70 || rect.top < innerHeight * .64 || rect.width < 24 || rect.width > 86 || rect.height < 24 || rect.height > 75) return false;
      const labelled = element.getAttribute('aria-labelledby')?.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ');
      const semantics = ['aria-label', 'title', 'data-testid', 'href'].map(name => element.getAttribute(name)).join(' ') + ' ' + labelled + ' ' + element.textContent.trim();
      return /baix|download|get[ _-]the[ _-]app|obter|install|instal/i.test(semantics);
    });
    const hasChat = document.querySelector('textarea[aria-label="Mensagem"],textarea[aria-label="Message"],[contenteditable="true"][role="textbox"]');
    if (!candidate && !hasChat) {
      if (anchor) { anchor.style.removeProperty('visibility'); anchor = null; }
      if (host) host.hidden = true;
      return;
    }
    ensureControl();
    host.hidden = false;
    if (candidate !== anchor) {
      anchor?.style.removeProperty('visibility');
      anchor = candidate;
      anchor?.style.setProperty('visibility', 'hidden', 'important');
    }
    const rect = anchor?.getBoundingClientRect();
    const size = rect ? Math.min(44, rect.width, rect.height) : 43;
    Object.assign(host.style, {
      left: (rect ? rect.left + (rect.width - size) / 2 : 15) + 'px',
      top: (rect ? rect.top + (rect.height - size) / 2 : Math.max(0, innerHeight - 89)) + 'px',
      width: size + 'px',
      height: size + 'px',
    });
  }

  ipcRenderer.on('muse-update:state', (_event, next) => {
    clearTimeout(dismiss);
    state = next;
    render();
    if (['current', 'offline'].includes(next.kind)) {
      dismiss = setTimeout(() => { state = { kind: 'idle' }; render(); }, 4500);
    }
  });
  document.addEventListener('DOMContentLoaded', () => {
    position();
    const timer = setInterval(position, 750);
    window.addEventListener('resize', position);
    window.addEventListener('pagehide', event => { if (!event.persisted) clearInterval(timer); });
  }, { once: true });
}
