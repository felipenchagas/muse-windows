const { ipcRenderer } = require('electron');

if (location.origin === 'https://muse.ai' && process.isMainFrame) {
  // Only observe composer availability while a notification is actually queued.
  let retry, waiting=false;
  function changed(){
    if(!waiting||retry)return;
    retry=setTimeout(()=>{retry=null;if(waiting)ipcRenderer.send('revive:available');},230);
  }
  const monitor=new MutationObserver(changed);
  ipcRenderer.on('revive:waiting',(_,value)=>{
    if(waiting===value)return;
    waiting=value;
    monitor.disconnect();
    if(waiting&&document.body){
      monitor.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-busy','disabled','aria-disabled','aria-label']});
      changed();
    }
  });
  document.addEventListener('input',changed,true);
  document.addEventListener('focusout',changed,true);
  let state = { kind: 'idle' };
  let host, button, notice, anchor;
  let dismiss;
  let refreshFrame;
  const chatContent = '#hatch-chat-scroll, [role="log"], article, [data-message-author-role]';
  const officialLabels = new Set([
    'baixar apps', 'baixar aplicativos', 'baixar o app', 'baixar o muse', 'obter o aplicativo',
    'aplicativos para celular', 'app para windows', 'app para mac',
    'download apps', 'download app', 'download the app', 'download muse', 'get the app',
    'get the muse app', 'mobile apps', 'windows app', 'mac app',
    'relatar um problema', 'report a problem', 'report an issue',
  ]);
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

  function officialControl(element) {
    const labels = [element.getAttribute('aria-label'), element.getAttribute('title'), element.textContent];
    if (labels.some(label => officialLabels.has(label?.trim().toLowerCase()))) return true;
    const href = element.getAttribute('href');
    if (!href) return false;
    try {
      const url = new URL(href, location.href);
      return (url.origin === location.origin && /^\/(?:api\/hatch\/app-download|app-download|download-app)(?:\/|$)/i.test(url.pathname)) ||
        (['apps.apple.com', 'play.google.com', 'apps.microsoft.com'].includes(url.hostname) && /(?:^|[./=_-])muse(?:$|[./&_-])/i.test(url.pathname + url.search));
    } catch { return false; }
  }

  function hideOfficialControls(controls) {
    for (const control of controls) {
      if (control === anchor || control.closest(chatContent) || !officialControl(control)) continue;
      if (!control.hidden) control.hidden = true;
      if (!control.inert) control.inert = true;
      if (control.style.display !== 'none') control.style.setProperty('display', 'none', 'important');
    }
  }

  function position() {
    if (!document.body) return;
    const controls = [...document.querySelectorAll('button, a[href], [role="button"], [role="menuitem"]')];
    const candidate = controls.find(element => {
      const rect = element.getBoundingClientRect();
      if (rect.left > 70 || rect.top < innerHeight * .64 || rect.width < 24 || rect.width > 86 || rect.height < 24 || rect.height > 75) return false;
      if (element.closest('[role="menu"], [role="dialog"], ' + chatContent)) return false;
      const labelled = element.getAttribute('aria-labelledby')?.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ');
      const semantics = ['aria-label', 'title', 'data-testid', 'href'].map(name => element.getAttribute(name)).join(' ') + ' ' + labelled + ' ' + element.textContent.trim();
      return /baix|download|get[ _-]the[ _-]app|obter|install|instal/i.test(semantics);
    });
    const hasChat = document.querySelector('textarea[aria-label="Mensagem"],textarea[aria-label="Message"],[contenteditable="true"][role="textbox"]');
    if (!candidate && !hasChat) {
      if (anchor) { anchor.style.removeProperty('visibility'); anchor = null; }
      if (host) host.hidden = true;
      hideOfficialControls(controls);
      return;
    }
    ensureControl();
    host.hidden = false;
    if (candidate !== anchor) {
      anchor?.style.removeProperty('visibility');
      anchor = candidate;
      anchor?.style.setProperty('visibility', 'hidden', 'important');
    }
    hideOfficialControls(controls);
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
    const observer = new MutationObserver(() => {
      if (refreshFrame) return;
      refreshFrame = requestAnimationFrame(() => {
        refreshFrame = null;
        position();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'title', 'href', 'data-testid'] });
    window.addEventListener('resize', position);
    window.addEventListener('pagehide', event => { if (!event.persisted) observer.disconnect(); });
  }, { once: true });
}

// The wide drawer and the narrow rail are mounted independently by the web app.
if (process.isMainFrame && location.origin === 'https://muse.ai') {
  window.addEventListener('DOMContentLoaded',()=>{
    let frame;
    const marked=new Set();
    function scan(){
      frame=0;
      const next=new Map(),seen=new Set();
      for(const x of [12,56,92,145,205]){
        for(const y of [.27,.72]){
          for(const node of document.elementsFromPoint(x,innerHeight*y)){
            if(seen.has(node)||node===document.body||node===document.documentElement)continue;
            seen.add(node);
            const r=node.getBoundingClientRect();
            if(r.left < -2||r.left>110||r.width<43||r.width>410||r.height<innerHeight*.68||
               node.closest('[role=dialog],dialog,#hatch-chat-scroll,[data-message-author-role]')||
               node.querySelector('#hatch-chat-scroll,[data-message-author-role],textarea[aria-label="Mensagem"]'))continue;
            if(!node.querySelector('button,[role=button],a[href],input')&&!node.matches('aside,nav,[role=navigation]'))continue;
            const kind=r.width<=105?'rail':'drawer';
            next.set(node,kind);
          }
        }
      }
      for(const node of marked)if(!next.has(node)){node.removeAttribute('data-muse-panel');marked.delete(node);}
      for(const [node,kind] of next){
        if(node.dataset.musePanel!==kind)node.dataset.musePanel=kind;
        marked.add(node);
      }
    }
    function schedule(){if(!frame)frame=requestAnimationFrame(scan);}
    const observer=new MutationObserver(entries=>{
      if(entries.some(e=>!e.target.closest?.('#hatch-chat-scroll,[data-message-author-role]')))schedule();
    });
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-expanded','data-state','hidden']});
    window.addEventListener('resize',schedule);
    document.addEventListener('transitionend',e=>{if(['width','transform','translate','max-width'].includes(e.propertyName))schedule();});
    document.addEventListener('click',()=>setTimeout(schedule,350),true);
    schedule();
  },{once:true});
}

// Keep the copy action outside the editable document and its undo history.
if (process.isMainFrame && location.origin === 'https://muse.ai') {
  window.addEventListener('DOMContentLoaded', () => {
    const host = document.createElement('div');
    host.id = 'muse-document-copy';
    host.style.cssText = 'position:fixed;z-index:2147483644;display:none';
    const root = host.attachShadow({mode:'closed'});
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('button{display:flex;align-items:center;gap:7px;border-radius:11px;padding:7px 12px;border:1px solid #416293;background:#142647;color:#dbedff;font:600 13px/16px system-ui;cursor:pointer}button:hover,button:focus-visible{background:#213c65;border-color:#72daff}button.done{color:#88ffd4;border-color:#48cead}');
    root.adoptedStyleSheets = [sheet];
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M15 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1"/></svg><span aria-live="polite"></span>';
    const label = copy.lastElementChild;
    root.append(copy);
    document.body.append(host);
    const panelStyle = new CSSStyleSheet();
    panelStyle.replaceSync('html[data-muse-document-open] #muse-auto-share-control{display:none!important}');
    document.adoptedStyleSheets.push(panelStyle);
    let editor, timer, frame;
    // The web client replaces the right panel with a compact Muse avatar.
    const reopen = document.createElement('button');
    reopen.type = 'button';
    reopen.textContent = 'Abrir painel';
    reopen.style.cssText = 'position:fixed;right:24px;top:64px;z-index:2147483643;background:#142647;border:1px solid #416293;border-radius:12px;padding:8px 14px;font:600 13px system-ui;color:#dbedff;cursor:pointer;display:none';
    document.body.append(reopen);
    let restoreUntil = 0, retry;
    function avatar() {
      const controls = new Set();
      for (const y of [32,55,76]) {
        for (const node of document.elementsFromPoint(innerWidth/2,y)) {
          const button = node.closest('button,[role="button"]');
          if (button) controls.add(button);
        }
      }
      for (const el of controls) {
        if (el.closest('#hatch-chat-scroll,[data-message-author-role],dialog,[role="dialog"],nav')) continue;
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.top > 110 || !r.width || r.width > 155 || r.height > 110 ||
            Math.abs(r.left+r.width/2-innerWidth/2)>100) continue;
        if ([el.ariaLabel,el.title,el.innerText,el.querySelector('img')?.alt].some(t=>t?.trim()==='Muse')) return el;
      }
    }
    function panel(open) {
      clearTimeout(retry);
      if (open) {
        restoreUntil = 0;
        reopen.style.display = 'none';
        return;
      }
      const target = avatar();
      if (target && restoreUntil > Date.now()) {
        restoreUntil = 0;
        target.click();
        retry = setTimeout(schedule,450);
        return;
      }
      if (restoreUntil > Date.now()) retry = setTimeout(schedule,150);
      reopen.style.display = target ? 'block' : 'none';
    }
    reopen.addEventListener('click', e=>{if(e.isTrusted && !editor) avatar()?.click();});
    function reset() {
      clearTimeout(timer);
      label.textContent = 'Copiar prompt';
      copy.classList.remove('done');
    }
    function layout() {
      frame = 0;
      const next = [...document.querySelectorAll('.ProseMirror,.tiptap,[data-lexical-editor],[contenteditable="true"],[contenteditable="plaintext-only"]')].find(el => {
        if (el.closest('#hatch-chat-scroll,[data-message-author-role],form,[aria-label="Mensagem"],[aria-label="Message"]')) return false;
        const r = el.getBoundingClientRect();
        return r.width >= 220 && r.right > 0 && r.left < innerWidth && el.checkVisibility({visibilityProperty:true}) &&
          (el.matches('.ProseMirror,.tiptap,[data-lexical-editor]') || r.height >= 140 || el.querySelector('h1,h2'));
      });
      document.documentElement.toggleAttribute('data-muse-document-open', !!next);
      if (editor && !next && innerWidth >= 1120) restoreUntil = Date.now()+2500;
      if (editor !== next) { editor = next; reset(); }
      panel(!!editor);
      if (!editor) { host.style.display = 'none'; return; }
      const r = editor.getBoundingClientRect();
      const first = editor.firstElementChild?.getBoundingClientRect() || r;
      const left = Math.max(8, first.left);
      const top = first.top - 54;
      host.style.left = left + 'px';
      host.style.top = top + 'px';
      host.style.display = top >= 36 && top < innerHeight - 32 && left < innerWidth - 150 ? 'block' : 'none';
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(layout); }
    copy.addEventListener('mousedown', e => e.preventDefault());
    copy.addEventListener('click', async e => {
      if (!e.isTrusted || !editor?.isConnected) return;
      const target = editor;
      const text = target.innerText.trim();
      try {
        if (!text) throw Error();
        await navigator.clipboard.writeText(text);
        if (target !== editor) return;
        copy.classList.add('done');
        label.textContent = 'Copiado!';
      } catch {
        label.textContent = text ? 'Tentar novamente' : 'Sem texto';
      }
      clearTimeout(timer);
      timer = setTimeout(reset, 2000);
    });
    new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['contenteditable','hidden']});
    window.addEventListener('resize', schedule);
    document.addEventListener('scroll', schedule, true);
    layout();
  }, {once:true});
}
