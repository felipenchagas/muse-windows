const { inspectShareTarget } = require('./share-target.cjs');

// Keep the opt-in flag separate from the remote page's JS and its forms.
function updateControl(initial, override, status, errorHint, integration) {
  if (location.origin !== 'https://muse.ai' || !document.body) return null;
  if(integration && status===null && errorHint===null){status=undefined;errorHint=undefined;}
  let state = globalThis.museShareControl;
  if (!state?.input.isConnected) {
    const host = document.createElement('div');
    host.id = 'muse-auto-share-control';
    Object.assign(host.style, { position: 'fixed', top: '12px', right: '24px', zIndex: '2147483647' });
    const root = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      :host{all:initial;color-scheme:dark}
      .bar{display:flex;align-items:center;gap:10px}
      button{display:flex;align-items:center;gap:10px;cursor:pointer;text-align:left;
        color:#edf5ff;background:#111d37;border:1px solid #375783;border-radius:16px;
        padding:8px 12px;box-shadow:0 5px 20px #03081d80;font:600 13px/17px "Segoe UI Variable Text","Segoe UI",sans-serif;
        user-select:none;transition:background .15s,border-color .15s,box-shadow .15s}
      button:hover{background:#182b4b;border-color:#659ee0}
      button:focus-visible{outline:2px solid #77dfff;outline-offset:3px}
      .reload-btn{padding:10px 13px;gap:8px;min-height:48px;box-sizing:border-box}
      .reload-btn svg{width:15px;height:15px;flex-shrink:0;transition:transform .35s ease}
      .reload-btn:hover svg{transform:rotate(90deg)}
      .reload-btn[data-spinning=true] svg{animation:muse-spin .75s linear infinite}
      .reload-btn[data-alert=true]{background:#2b1f12;border-color:#f59e0b;color:#fde68a;box-shadow:0 0 14px #f59e0b55;animation:muse-pulse 1.8s ease-in-out infinite}
      .reload-btn[data-alert=true]:hover{background:#3b2916;border-color:#fbbf24}
      .share-btn{gap:14px}
      small{display:block;color:#b8c9e4;font:400 11.5px/15px "Segoe UI Variable Text","Segoe UI",sans-serif}
      i{display:block;width:38px;height:22px;background:#43577a;border-radius:12px;transition:background .16s}
      i::after{content:"";display:block;width:16px;height:16px;margin:3px;border-radius:50%;
        background:white;box-shadow:0 1px 3px #0004;transition:transform .18s ease-out}
      [aria-checked=true] i{background:linear-gradient(118deg,#6249e2,#237ec8);box-shadow:0 0 10px #69d9ff42}
      [aria-checked=true] i::after{transform:translateX(16px)}
      [aria-checked=true] small{color:#83e6ff}
      .bar{gap:6px;align-items:center}
      .bar button{font-size:12px;padding:6px 10px;gap:8px;line-height:15px;border-radius:13px}
      .bar .reload-btn{min-height:36px;padding:10px}
      .reload-btn:not([data-alert=true]) span{display:none}
      .revive-btn[aria-checked=true]{border-color:#2abfa2;background:#102e38}
      .revive-btn[aria-checked=true] i{background:#159879;box-shadow:0 0 10px #1bdba435}
      .revive-btn[aria-checked=true] small{color:#83ffe0}
      .share-btn span,.revive-btn span{display:grid;align-items:center}
      .short{display:none}
      .switches{display:flex;gap:6px}
      .bar.docked .switches{position:fixed;flex-direction:column;gap:7px;width:99px}
      .docked .switches button{width:100%;justify-content:space-between;gap:3px;padding:7px 6px;font-size:11.5px;background-color:#111f3de8}
      .docked .switches button{display:grid;grid-template-columns:1fr 30px;grid-template-rows:16px 18px;gap:4px 0;padding:7px 6px;border-radius:14px}
      .docked .switches span{display:contents}
      .docked .short,.docked .revive-btn b{display:block;grid-column:1/-1;white-space:nowrap;font:600 10.25px/16px "Segoe UI",sans-serif;letter-spacing:-.25px}
      .docked .revive-btn b{font-size:12px;letter-spacing:0}
      .docked .switches i{justify-self:end}
      .docked .long{display:none}
      .docked i{width:28px;height:17px;flex-shrink:0}
      .docked i::after{margin:2px;width:13px;height:13px}
      .docked [aria-checked=true] i::after{transform:translateX(11px)}
      .docked small{font-size:10px;max-width:56px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      @keyframes muse-spin{to{transform:rotate(360deg)}}
      @keyframes muse-pulse{0%,100%{box-shadow:0 0 10px #f59e0b40}50%{box-shadow:0 0 18px #f59e0b88}}
      @media(prefers-reduced-motion:reduce){button,i,i::after,.reload-btn svg,.reload-btn[data-alert=true]{transition:none;animation:none}}
      @media(forced-colors:active){i{outline:1px solid ButtonText}i::after{background:ButtonText}}
    `);
    root.adoptedStyleSheets = [sheet];
    const bar = document.createElement('div');
    bar.className = 'bar';

    const reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.className = 'reload-btn';
    reloadBtn.setAttribute('aria-label', 'Recarregar Muse');
    reloadBtn.title = 'Recarregar a página do Muse (F5 / Ctrl+R) — útil quando travar ou aparecer "Mensagem não entregue".';
    reloadBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg><span class="reload-lbl">Recarregar</span>';
    const reloadLbl = reloadBtn.querySelector('.reload-lbl');

    const input = document.createElement('button');
    input.type = 'button';
    input.className = 'share-btn';
    input.setAttribute('role','switch');
    input.setAttribute('aria-label','Auto-compartilhar');
    input.title = 'Quando ligado, aprova compartilhamentos com sites e publicação de Reels no Instagram.';
    const label = document.createElement('span');
    const detail = document.createElement('small');
    detail.setAttribute('role','status');
    const track = document.createElement('i');
    track.setAttribute('aria-hidden','true');
    label.innerHTML='<b class="long">Auto-compartilhar</b><b class="short">Auto-compartilhar</b>';
    label.append(detail);
    input.append(label, track);

    const revive=document.createElement('button');
    revive.type='button';
    revive.className='revive-btn';
    revive.setAttribute('role','switch');
    revive.setAttribute('aria-label','Integração com Revive');
    revive.innerHTML='<span><b>Revive</b><small></small></span><i aria-hidden="true"></i>';
    const switches=document.createElement('div');
    switches.className='switches';switches.append(input,revive);
    bar.append(reloadBtn,switches);
    const place=()=>{
      const center=innerWidth-180;
      // Find the profile circle in the right pane without depending on generated class names.
      let rect;
      if(innerWidth>=1120){
        for(const el of document.elementsFromPoint(center,136)){
          const r=el.getBoundingClientRect();
          if(r.width>=92&&r.width<=148&&r.height>=92&&r.height<=148&&r.top>=24&&r.top<=130&&
            Math.abs(r.width-r.height)<12&&innerWidth-r.right>=107&&!el.closest('#hatch-chat-scroll,[role=dialog]')){
            rect=r;break;
          }
        }
      }
      bar.classList.toggle('docked',!!rect);
      if(rect){switches.style.right='9px';switches.style.top=Math.round(rect.top+rect.height/2-58)+'px';}
      else{switches.style.right='';switches.style.top='';}
    };
    root.append(bar);
    document.body.append(host);
    state = globalThis.museShareControl = {
      input, revive, place, integration:integration||{}, toggle:null,
      reloadBtn,
      reloadLbl,
      enabled: state?.enabled ?? initial,
      status: '',
      reloadRequested: false,
      alertText: '',
    };
    state.render = () => {
      input.setAttribute('aria-checked', String(state.enabled));
      detail.textContent = state.enabled ? ('Ligado ' + state.status).trim() : 'Desligado';
      const on=!!state.integration.enabled;
      revive.setAttribute('aria-checked',String(on));
      revive.querySelector('small').textContent=state.integration.hint||(on?'Ligado':state.integration.configured?'Pausado':'Ativar');
      revive.title=(on?'Pausar integração e acesso MCP sem excluir sua chave. ':'Ativar avisos do Revive neste chat. ')+
        'Requer Revive 0.9.26 conectado. Os avisos entram neste chat quando o campo está livre. Se aparecer Confira, verifique o envio manualmente.';
      const hasAlert = Boolean(state.alertText);
      reloadBtn.setAttribute('data-alert', String(hasAlert));
      if (!reloadBtn.getAttribute('data-spinning') || reloadBtn.getAttribute('data-spinning') === 'false') {
        reloadLbl.textContent = hasAlert ? state.alertText : 'Recarregar';
      }
    };
    reloadBtn.addEventListener('click', e => {
      if (!e.isTrusted) return;
      reloadBtn.setAttribute('data-spinning', 'true');
      reloadLbl.textContent = 'Recarregando...';
      state.reloadRequested = true;
    });
    revive.addEventListener('click',e=>{
      if(!e.isTrusted||state.toggle!==null)return;
      state.toggle=!state.integration.enabled;
      state.integration={...state.integration,hint:'Aguarde'};
      state.render();
    });
    input.addEventListener('click', e => {
      if (!e.isTrusted) return;
      state.enabled = !state.enabled;
      state.status = '';
      state.render();
    });
    state.render();
  }
  if (typeof override === 'boolean' || status !== undefined || errorHint !== undefined) {
    if (typeof override === 'boolean') state.enabled = override;
    if (status !== undefined) state.status = status || '';
    if (errorHint !== undefined) state.alertText = errorHint || '';
    state.render();
  }
  if(integration){
    state.place();
    if(state.toggle===null&&JSON.stringify(integration)!==JSON.stringify(state.integration)){
      state.integration=integration;state.render();
    }
  }
  const toggle=integration?state.toggle:null;
  if(integration)state.toggle=null;
  const reloadRequested = Boolean(state.reloadRequested);
  if (reloadRequested) state.reloadRequested = false;
  return { enabled: state.enabled, reloadRequested, toggle };
}

function inspectDeliveryError() {
  const main = document.querySelector('main') || document.body;
  if (!main) return null;
  const rx = /(mensagem n[aã]o entregue|n[aã]o foi entregue|n[aã]o foi poss[ií]vel enviar|erro ao enviar|message not delivered|not delivered|failed to send|sem conex[aã]o|desconectado|reconectando|connection lost|something went wrong)/i;
  const candidates = main.querySelectorAll('[role="alert"],[role="status"],button,span,p,div');
  for (let i = candidates.length - 1; i >= Math.max(0, candidates.length - 160); i--) {
    const el = candidates[i];
    if (el.children.length > 2) continue;
    const txt = (el.innerText || '').trim();
    if (!txt || txt.length > 140) continue;
    const m = txt.match(rx);
    if (m) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return m[1];
    }
  }
  return null;
}

function inView(wc, fn, ...args) {
  const code = '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')';
  return wc.executeJavaScriptInIsolatedWorld(1004, [{code}]);
}

class ShareController {
  constructor(wc, onChange, log) {
    this.wc = wc;
    this.onChange = onChange;
    this.log = log;
    this.enabled = false;
    this.sent = new Set();
    this.revision = 0;
    this.errorSince = 0;
    this.lastAutoReload = 0;
    this.lastErrorCheck = 0;
  }
  set(enabled) {
    this.enabled = enabled === true;
    this.override = this.enabled;
    this.revision++;
  }
  start() {
    this.stop();
    this.log('watcher-started', {version:3, enabled:this.enabled});
    this.timer = setInterval(() => this.poll(), 650);
    this.poll();
  }
  stop() {
    this.revision++;
    clearInterval(this.timer);
    this.timer = null;
  }
  async close() {
    this.stop();
    // A user can close the window sooner than the next 650 ms poll.
    if (this.wc.isDestroyed() || this.wc.isLoadingMainFrame()) return;
    try {
      const {enabled,toggle} = await inView(this.wc, () => ({enabled:globalThis.museShareControl?.enabled,toggle:globalThis.museShareControl?.toggle}));
      if(typeof toggle==='boolean')this.inbox?.set(toggle);
      if (typeof enabled === 'boolean' && enabled !== this.enabled) this.onChange(enabled);
    } catch (e) {
      this.report('share-close-error', {detail:e.message.slice(0,180)});
    }
  }
  report(event, info = {}) {
    const signature = event + JSON.stringify(info);
    if (this.last !== signature) this.log(event, info);
    this.last = signature;
  }
  async poll() {
    const wc = this.wc, revision = this.revision;
    if (this.busy || wc.isDestroyed() || !wc.getURL().startsWith('https://muse.ai/')) return;
    this.busy = true;
    try {
      const ctrl = await inView(wc, updateControl, this.enabled, this.override, undefined, undefined, this.inbox?.state());
      if (revision !== this.revision || ctrl === null) return;
      this.override = undefined;
      if(typeof ctrl.toggle==='boolean')this.inbox?.set(ctrl.toggle);
      if (ctrl.reloadRequested) {
        this.log('manual-reload-requested');
        this.errorSince = 0;
        this.lastAutoReload = Date.now();
        wc.reload();
        return;
      }
      const now = Date.now();
      if (now - this.lastErrorCheck >= 2000) {
        this.lastErrorCheck = now;
        const errText = await inView(wc, inspectDeliveryError);
        if (errText) {
          if (!this.errorSince) this.errorSince = now;
          const elapsed = Math.floor((now - this.errorSince) / 1000);
          const canAuto = now - this.lastAutoReload > 90000;
          await inView(wc, updateControl, ctrl.enabled, null, undefined, 'Reconectar');
          if (canAuto && elapsed >= 12) {
            this.log('auto-reload-on-error', { errText });
            this.errorSince = 0;
            this.lastAutoReload = now;
            await inView(wc, updateControl, ctrl.enabled, null, undefined, '');
            wc.reload();
            return;
          }
        } else if (this.errorSince) {
          this.errorSince = 0;
          await inView(wc, updateControl, ctrl.enabled, null, undefined, '');
        }
      }
      const enabled = ctrl.enabled;
      if (enabled !== this.enabled) {
        this.enabled = enabled;
        this.log('setting-changed', {enabled});
        this.onChange(enabled);
      }
      if (!enabled) return;
      const target = await inView(wc, inspectShareTarget);
      if (revision !== this.revision) return;
      if (!target.found) {
        if (this.pending && !target.diagnostics.cards) {
          this.log('card-closed', {label:this.pending.label});
          this.pending = null;
          await inView(wc, updateControl, enabled, null, '');
        }
        this.report('waiting-for-target', target.diagnostics);
        return;
      }
      if (this.sent.has(target.key)) {
        if (this.pending && Date.now()-this.pending.time > 8000 && !this.pending.warned) {
          this.pending.warned = true;
          this.log('card-still-open', {label:target.label});
          await inView(wc, updateControl, enabled, null, '· Confira o pedido');
        }
        return;
      }
      // Recheck the card and the checkbox in the very same JS task that clicks.
      // Reserve before dispatch. Never retry an uncertain click on a public post.
      this.sent.add(target.key);
      if (this.sent.size > 256) this.sent.delete(this.sent.values().next().value);
      this.log('target-found', {label:target.label});
      const result = await inView(wc, inspectShareTarget, target.key);
      if (!result.clicked) {
        this.sent.delete(target.key);
        this.report('target-changed');
        return;
      }
      this.pending = {label:target.label, time:Date.now()};
      this.report('button-clicked', {label:target.label});
      await inView(wc, updateControl, enabled, null, '· Clique enviado');
    } catch (e) {
      this.report('share-error', {detail:e.message.slice(0,180)});
    } finally {
      this.busy = false;
    }
  }
}
module.exports = { ShareController, inView, updateControl };
