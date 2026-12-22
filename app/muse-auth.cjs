const {serviceUrl,watchPopup}=require('./service-window.cjs');
const { ShareController } = require('./share-controller.cjs');
const { MuseChat } = require('./muse-chat.cjs');
const { mountGlobe } = require('./muse-globe.cjs');
const fs = require('node:fs');
const path = require('node:path');
const museTheme = fs.readFileSync(path.join(__dirname, 'muse-theme.css'), 'utf8');
const land = fs.readFileSync(path.join(__dirname, 'muse-land.bin')).toString('base64');

const PARTITION = 'persist:muse-cloud';
const webPreferences = { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true };

function trusted(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && ['muse.ai','meta.ai','meta.com','facebook.com','instagram.com']
      .some(domain => u.hostname === domain || u.hostname.endsWith('.' + domain));
  } catch { return false; }
}

function officialAppDownload(value) {
  try {
    const url = new URL(value);
    return ['muse.ai', 'www.muse.ai'].includes(url.hostname) &&
      /^\/(?:api\/hatch\/app-download|app-download|download-app)(?:\/|$)/i.test(url.pathname);
  } catch { return false; }
}

// Meta wraps outbound chat links in an HTTPS tracking URL. Keep its redirect
// in the browser, outside the isolated service login window.
function browserLink(value, popup) {
  let u;
  try { u = new URL(value); } catch { return ''; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password ||
      u.hostname.endsWith('.invalid') || officialAppDownload(value) || u.href.length > 2048) return '';
  if (['l.meta.ai','l.facebook.com','l.instagram.com'].includes(u.hostname)) {
    return u.protocol === 'https:' && !u.port ? u.href : '';
  }
  if (popup || trusted(value) || serviceUrl(value)) return '';
  if (u.protocol === 'http:' && (trusted('https:'+u.href.slice(5)) || serviceUrl('https:'+u.href.slice(5)))) return '';
  return u.href;
}

class MuseAuth {
  constructor(owner, onShareChange, profileRoot) {
    this.owner = owner;
    this.profileRoot = profileRoot;
    this.popups = new Set();
    const wc = owner.webContents;
    this.attach(wc);
    const blockInstaller = (event, item) => {
      if (item.getURLChain().some(officialAppDownload)) event.preventDefault();
    };
    const session = wc.session;
    session.on('will-download', blockInstaller);
    wc.once('destroyed', () => session.removeListener('will-download', blockInstaller));
    this.chat = new MuseChat(wc);
    this.share = new ShareController(wc, onShareChange, (event,data) => this.logShare(event,data));
    wc.on('dom-ready', () => {
      if (wc.getURL().startsWith('https://muse.ai/')) {
        wc.insertCSS(museTheme, { cssOrigin: 'user' }).catch(() => {});
        wc.executeJavaScriptInIsolatedWorld(1005, [{ code: '(' + mountGlobe + ')(' + JSON.stringify(land) + ')' }]).catch(() => {});
      }
    });
    wc.on('did-start-navigation', (_,url,inPlace,main) => {
      if (main && !inPlace) this.share.stop();
    });
    wc.on('did-finish-load', () => {
      if (!this.closing && wc.getURL().startsWith('https://muse.ai/')) this.share.start();
    });
  }

  logShare(event, data = {}) {
    try {
      const file = path.join(this.profileRoot, 'data', 'desktop', 'auto-share.log');
      fs.mkdirSync(path.dirname(file), {recursive:true});
      fs.appendFileSync(file,JSON.stringify({at:new Date().toISOString(),event,...data})+'\n');
    } catch {}
  }

  attach(wc, fail = null) {
    const external = url => {
      if (!fail && wc.getURL && !/^https:\/\/(www\.)?muse\.ai\//i.test(wc.getURL())) return false;
      const target = browserLink(url, !!fail);
      if (!target) return false;
      const open = this.openExternal || (href => require('electron').shell.openExternal(href));
      open(target).then(() => {
        if (fail && !wc.isDestroyed()) wc.close();
      }).catch(() => {
        if (!this.owner.isDestroyed()) require('electron').dialog.showMessageBox(this.owner, {
          type:'warning', title:'Muse Windows', message:'Não foi possível abrir o navegador padrão.',
          detail:'Confira o navegador padrão nas configurações do Windows.', buttons:['OK']
        });
      });
      return true;
    };
    const allowed=url=>!officialAppDownload(url)&&(trusted(url)||!!fail&&(url==='about:blank'||serviceUrl(url)));
    wc.on('will-navigate', (event,url) => {
      if (external(url)) { event.preventDefault(); return; }
      if(!allowed(url)){event.preventDefault();fail?.();}
    });
    wc.on('will-redirect', (event,url,_inPlace,main) => {
      if(officialAppDownload(url)||(fail&&main!==false&&!allowed(url))){event.preventDefault();fail?.();}
    });
    wc.setWindowOpenHandler(({url}) => {
      if (external(url)) return {action:'deny'};
      if(officialAppDownload(url)||!(trusted(url)||serviceUrl(url)||url==='about:blank'))return {action:'deny'};
      return {action:'allow',overrideBrowserWindowOptions:{width:680,height:800,parent:this.owner,backgroundColor:'#0a1226',
        autoHideMenuBar:true,webPreferences:{...webPreferences,webSecurity:true,allowRunningInsecureContent:false}}};
    });
    wc.on('did-create-window',popup=>{
      this.popups.add(popup);
      popup.setMenu(null);
      this.attach(popup.webContents,watchPopup(popup));
      popup.on('closed',()=>this.popups.delete(popup));
    });
  }

  async close() {
    this.closing = true;
    const session = this.owner.webContents.session;
    await this.share.close();
    await session.cookies.flushStore();
    session.flushStorageData();
    for (const popup of this.popups) if (!popup.isDestroyed()) popup.destroy();
  }
}
module.exports = { MuseAuth, trusted, officialAppDownload, webPreferences };
