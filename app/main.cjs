const { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, screen, Tray } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');
const { MuseAuth, webPreferences } = require('./muse-auth.cjs');
const { MuseUpdater } = require('./muse-updater.cjs');

const workbench = process.env.MUSE_WORKBENCH_ROOT && path.resolve(process.env.MUSE_WORKBENCH_ROOT);
const root = workbench || path.join(process.env.LOCALAPPDATA, 'MuseWindows', 'profile');
const bridgePort = workbench ? 47891 : 47892;
const build = require('./package.json').version;
app.setPath('userData',path.join(root,'data/desktop'));
app.setPath('sessionData',path.join(root,'data/browser'));
const appId = workbench ? 'EmpresarialWeb.Muse.Workbench' : 'EmpresarialWeb.Muse.Windows';
app.setName?.('Muse Windows');
app.setAppUserModelId(appId);
const icon = path.join(__dirname, 'muse-icon.ico');

const settingsFile = path.join(root,'data/desktop/settings.json');
let prefs = {};
try { prefs = JSON.parse(fs.readFileSync(settingsFile,'utf8')); } catch {}
function saveShare(enabled) {
  prefs.autoShare = Boolean(enabled);
  fs.mkdirSync(path.dirname(settingsFile), {recursive:true});
  fs.writeFileSync(settingsFile,JSON.stringify(prefs,null,2));
}

let win, tray, closing = false;
function activate() {
  if (!win || closing || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.setSkipTaskbar(false);
  win.show();
  win.focus();
}

function hideToTray() {
  if (!win || closing || win.isDestroyed()) return;
  win.setSkipTaskbar(true);
  win.hide();
}

// The chat is the BrowserWindow itself. MCP requests never mount or switch views.
function startBridge(cloud) {
  const wc = win.webContents;
  const key = workbench ? null : require('node:crypto').randomBytes(32).toString('hex');
  fs.mkdirSync(root,{recursive:true});
  if (key) fs.writeFileSync(path.join(root,'mcp.key'),key,{mode:0o600});
  const server = http.createServer(async (req,res) => {
    if (req.url === "/revive-note") return receiveNote(req,res);
    if (key && (req.headers.origin || req.headers.host !== '127.0.0.1:47892' || req.headers.authorization !== 'Bearer ' + key)) {
      res.writeHead(403); res.end(); return;
    }
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control','no-store');
    try {
      if (closing || wc.isDestroyed()) throw Error('O Muse está fechando.');
      const url = new URL(req.url || '/', 'http://127.0.0.1:' + bridgePort);
      if (req.method === 'POST' && url.pathname === '/reload') {
        wc.reload();
        res.end(JSON.stringify({ok:true,reloaded:true}));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/status') {
        res.end(JSON.stringify({ok:true, version:build, url:wc.getURL(), mode:'cloud', layout:'chat-only', loading:wc.isLoadingMainFrame()}));
        return;
      }
      if (wc.isLoadingMainFrame() || !wc.getURL().startsWith('https://muse.ai/')) {
        throw Error('Aguarde o carregamento da conversa do Muse.');
      }
      if (req.method === 'GET' && url.pathname === '/messages') {
        const limit = Math.min(50,Math.max(1,Number.parseInt(url.searchParams.get('limit'),10) || 15));
        const text=await wc.executeJavaScript(`(()=>{const main=document.querySelector('main')||document.body;const blocks=[...main.querySelectorAll('[role="article"],[data-message-author-role],article,div[dir="auto"]')].map(el=>(el.innerText||'').trim()).filter(t=>t.length>0);const dedup=[];for(const t of blocks){if(!dedup.length||dedup[dedup.length-1]!==t)dedup.push(t);}return dedup.slice(-${limit});})()`);
        res.end(JSON.stringify({ok:true,url:wc.getURL(),messages:text}));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/send') {
        let raw = '';
        req.setEncoding('utf8');
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 256 * 1024) throw Error('Mensagem longa demais.');
        }
        const body = JSON.parse(raw || '{}');
        if (typeof body.text !== 'string' || !body.text.trim()) throw Error('Campo text obrigatório.');
        const out = await cloud.chat.send(body.text);
        res.end(JSON.stringify({ok:true,...out}));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ok:false,error:'Rota não encontrada.'}));
    } catch (err) {
      res.statusCode = 400;
      res.end(JSON.stringify({ok:false,error:err?.message || String(err)}));
    }
  });
  server.on('error', err => console.error('MCP local indisponível',err.code));
  const receiveNote=require('./revive-note.cjs').attach(server,wc,bridgePort,activate);
  server.listen(bridgePort,'127.0.0.1');
  return server;
}

async function start() {
  Menu.setApplicationMenu(null);
  if (nativeTheme) nativeTheme.themeSource = 'dark';
  const area = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width:Math.min(1320,area.width),height:Math.min(880,area.height),minWidth:900,minHeight:500,
    title:`Muse Windows ${build} · Empresarial Web`,icon,backgroundColor:'#090f22',
    skipTaskbar:false,
    webPreferences:{...webPreferences, preload:path.join(__dirname, 'update-preload.cjs')}
  });
  if (!process.env.MUSE_LOCAL_VOICE_HOST) require('./voice-note.cjs').attachNote(win,dialog);
  let captionTimer;
  function applyCaptionColor() {
    if (process.platform !== 'win32') return;
    clearTimeout(captionTimer);
    // Chromium finishes the native frame during the first show or activation.
    captionTimer = setTimeout(() => {
      if (win.isDestroyed() || !win.isVisible()) return;
      const nativeHandle = win.getNativeWindowHandle();
      const handle = nativeHandle.length === 4 ? BigInt(nativeHandle.readUInt32LE()) : nativeHandle.readBigUInt64LE();
      execFile(path.join(__dirname,'MuseWindowStyle.exe'), [String(handle),String(process.pid)], {windowsHide:true}, () => {});
    }, 100);
  }
  win.on('show',applyCaptionColor);
  win.on('focus',applyCaptionColor);
  win.webContents.on('did-finish-load',applyCaptionColor);
  applyCaptionColor();
  const mcp = Boolean(workbench) || process.argv.includes('--mcp');
  const updater = new MuseUpdater({ win, app, version: build, workbench, mcp });
  const launcher = workbench ? path.join(workbench, 'MuseWindows.exe') : path.join(root, '..', 'MuseLauncher.exe');
  win.setIcon(icon);
  win.setAppDetails({
    appId,
    appIconPath: icon,
    appIconIndex: 0,
    relaunchDisplayName: 'Muse Windows',
    relaunchCommand: fs.existsSync(launcher) ? '"' + launcher + '"' : '"' + process.execPath + '" "' + __filename + '"',
  });
  if (Tray) {
    try {
      tray = new Tray(icon, 'd3eb4950-8b53-4f4f-922b-47263b213ad8');
      tray.setToolTip('Muse Windows · Empresarial Web');
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Abrir Muse', click: activate },
        { label: 'Recarregar Muse (F5)', click: () => { if (win && !win.isDestroyed()) win.webContents.reload(); } },
        { label: 'Recolher para a bandeja', click: hideToTray },
        { label: 'Atualizações do Muse', click: () => { activate(); updater.click(); } },
        { label: 'Versão ' + build, enabled: false },
        { type: 'separator' },
        { label: 'Sair do Muse', click: () => app.quit() },
      ]));
      tray.on('click', activate);
    } catch {
      tray?.destroy();
      tray = null;
    }
  }
  win.on('page-title-updated', event => event.preventDefault());
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r'))) {
      event.preventDefault();
      win.webContents.reload();
    }
  });
  const cloud = new MuseAuth(win,saveShare,root);
  cloud.share.set(Boolean(prefs.autoShare));
  const {createInbox,deliver}=require('./revive-inbox.cjs');
  const page=win.webContents;
  const inbox=cloud.share.inbox=createInbox({
    root:process.env.LOCALAPPDATA,
    url:()=>page.isDestroyed()?'':page.getURL(),
    send:(text,claim,here)=>deliver(page,cloud.chat,text,claim,here),
    changed:state=>{
      if(!page.isDestroyed()&&page.getURL().startsWith('https://muse.ai/'))
        page.send('revive:waiting',state.enabled&&state.hint==='Na fila');
    }
  });
  inbox.start();
  page.on('did-finish-load',()=>inbox.wake());
  page.on('did-navigate-in-page',()=>inbox.wake());
  win.on('focus',()=>inbox.wake());
  ipcMain.on('revive:available',event=>{
    if(event.sender===page&&event.senderFrame===page.mainFrame&&page.getURL().startsWith('https://muse.ai/')&&inbox.state().hint==='Na fila')inbox.wake();
  });
  const bridge = mcp ? startBridge(cloud) : null;
  if (ipcMain) {
    ipcMain.on('muse-update:click', event => {
      if (event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame &&
          event.senderFrame.url.startsWith('https://muse.ai/')) updater.click();
    });
    win.webContents.on('did-finish-load', () => updater.render());
    updater.start();
  }
  win.on('close', event => {
    event.preventDefault();
    if (closing) return;
    closing = true;
    clearTimeout(captionTimer);
    updater.stop();
    tray?.destroy();
    tray = null;
    inbox.close();
    bridge?.close();
    cloud.close().catch(() => {}).finally(() => win.destroy());
  });

  const wc = win.webContents;
  let showingError = false;
  async function recover() {
    if (closing || showingError || win.isDestroyed()) return;
    showingError = true;
    try {
      const result = await dialog.showMessageBox(win, {
        type:'warning', title:'Muse Windows', message:'Não foi possível carregar o Muse.',
        buttons:['Tentar novamente','Fechar'], defaultId:0, cancelId:1, noLink:true
      });
      if (closing) return;
      showingError = false;
      if (result.response === 0) openChat();
      else app.quit();
    } finally { showingError = false; }
  }
  function openChat() {
    wc.loadURL('https://muse.ai/').catch(err => {
      if (err.code !== 'ERR_ABORTED' && err.errno !== -3) recover();
    });
  }
  wc.on('did-fail-load', (_,code,description,url,isMain) => {
    if (isMain && code !== -3) recover();
  });
  wc.on('render-process-gone', () => recover());
  openChat();
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance',activate);
  app.whenReady().then(start);
} else app.quit();
app.on('window-all-closed', () => app.quit());
