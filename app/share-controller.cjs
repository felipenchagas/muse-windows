const { inspectShareTarget } = require('./share-target.cjs');

// Keep the opt-in flag separate from the remote page's JS and its forms.
function updateControl(initial, override, status) {
  if (location.origin !== 'https://muse.ai' || !document.body) return null;
  let state = globalThis.museShareControl;
  if (!state?.input.isConnected) {
    const host = document.createElement('div');
    host.id = 'muse-auto-share-control';
    Object.assign(host.style, { position: 'fixed', top: '12px', right: '24px', zIndex: '2147483647' });
    const root = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      :host{all:initial;color-scheme:dark}
      button{display:flex;align-items:center;gap:14px;cursor:pointer;text-align:left;
        color:#edf5ff;background:#111d37;border:1px solid #375783;border-radius:16px;
        padding:8px 12px;box-shadow:0 5px 20px #03081d80;font:600 13px/17px "Segoe UI Variable Text","Segoe UI",sans-serif;
        user-select:none;transition:background .15s}
      button:hover{background:#182b4b;border-color:#659ee0}
      button:focus-visible{outline:2px solid #77dfff;outline-offset:3px}
      small{display:block;color:#b8c9e4;font:400 11.5px/15px "Segoe UI Variable Text","Segoe UI",sans-serif}
      i{display:block;width:38px;height:22px;background:#43577a;border-radius:12px;transition:background .16s}
      i::after{content:"";display:block;width:16px;height:16px;margin:3px;border-radius:50%;
        background:white;box-shadow:0 1px 3px #0004;transition:transform .18s ease-out}
      [aria-checked=true] i{background:linear-gradient(118deg,#6249e2,#237ec8);box-shadow:0 0 10px #69d9ff42}
      [aria-checked=true] i::after{transform:translateX(16px)}
      [aria-checked=true] small{color:#83e6ff}
      @media(prefers-reduced-motion:reduce){button,i,i::after{transition:none}}
      @media(forced-colors:active){i{outline:1px solid ButtonText}i::after{background:ButtonText}}
    `);
    root.adoptedStyleSheets = [sheet];
    const input = document.createElement('button');
    input.type = 'button';
    input.setAttribute('role','switch');
    input.setAttribute('aria-label','Auto-compartilhar');
    input.title = 'Quando ligado, aprova compartilhamentos com sites e publicação de Reels no Instagram.';
    const label = document.createElement('span');
    const detail = document.createElement('small');
    detail.setAttribute('role','status');
    const track = document.createElement('i');
    track.setAttribute('aria-hidden','true');
    label.append('Auto-compartilhar', detail);
    input.append(label, track);
    root.append(input);
    document.body.append(host);
    state = globalThis.museShareControl = { input, enabled: state?.enabled ?? initial, status: '' };
    state.render = () => {
      input.setAttribute('aria-checked', String(state.enabled));
      detail.textContent = state.enabled ? ('Ligado ' + state.status).trim() : 'Desligado';
    };
    input.addEventListener('click', e => {
      if (!e.isTrusted) return;
      state.enabled = !state.enabled;
      state.status = '';
      state.render();
    });
    state.render();
  }
  if (typeof override === 'boolean' || status !== undefined) {
    if (typeof override === 'boolean') state.enabled = override;
    state.status = status || '';
    state.render();
  }
  return state.enabled;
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
      const enabled = await inView(this.wc, () => globalThis.museShareControl?.enabled);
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
      const enabled = await inView(wc, updateControl, this.enabled, this.override);
      if (revision !== this.revision || enabled === null) return;
      this.override = undefined;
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
