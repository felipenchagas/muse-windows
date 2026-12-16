const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');

const releases = 'https://github.com/felipenchagas/muse-windows/releases/';
const versionPattern = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
const allowedHosts = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'github-releases.githubusercontent.com']);

function isNewer(candidate, current) {
  if (!versionPattern.test(candidate) || !versionPattern.test(current)) return false;
  const old = current.split('.').map(Number);
  const next = candidate.split('.').map(Number);
  const difference = next.findIndex((value, index) => value !== old[index]);
  return difference !== -1 && next[difference] > old[difference];
}

async function download(url, maxBytes, request = fetch) {
  const signal = AbortSignal.timeout(18000);
  let destination = new URL(url);
  for (let hop = 0; hop < 8; hop++) {
    if (destination.protocol !== 'https:' || destination.port || destination.username || destination.password || !allowedHosts.has(destination.hostname)) {
      throw Error('Endereço da atualização inválido.');
    }
    const response = await request(destination, { redirect: 'manual', cache: 'no-store', signal });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw Error('Redirecionamento inválido.');
      destination = new URL(location, destination);
      continue;
    }
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes) {
      await response.body?.cancel();
      throw Error('O GitHub não entregou o arquivo de atualização.');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > maxBytes) throw Error('Arquivo de atualização maior que o esperado.');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  throw Error('A atualização excedeu o limite de redirecionamentos.');
}

async function latest(current, request) {
  const manifest = JSON.parse((await download(releases + 'latest/download/manifest.json', 8192, request)).toString('utf8'));
  if (!versionPattern.test(manifest?.version)) throw Error('Versão inválida.');
  if (!isNewer(manifest.version, current)) return null;
  if (!/^[a-f0-9]{64}$/.test(manifest.launcherSha256)) throw Error('A atualização não tem uma verificação do launcher.');
  return { version: manifest.version, launcherSha256: manifest.launcherSha256 };
}

class MuseUpdater {
  constructor({ win, app, version, workbench, mcp, request = fetch }) {
    this.win = win;
    this.app = app;
    this.version = version;
    this.workbench = workbench;
    this.mcp = mcp;
    this.request = request;
    this.state = { kind: 'idle' };
  }
  render() {
    if (this.stopped || this.win.isDestroyed()) return;
    const wc = this.win.webContents;
    if (!wc.isDestroyed() && wc.getURL().startsWith('https://muse.ai/')) wc.send('muse-update:state', this.state);
  }
  show(kind, version) {
    this.state = { kind, version };
    this.render();
  }
  start() {
    this.timer = setInterval(() => this.check(), 15 * 60 * 1000);
    this.timer.unref();
    this.check();
  }
  stop() {
    this.stopped = true;
    clearInterval(this.timer);
  }
  check() {
    if (this.stopped || this.installing) return Promise.resolve(false);
    if (!this.pendingCheck) {
      this.pendingCheck = latest(this.version, this.request).then(release => {
        this.release = release;
        if (!this.userClick) this.show(release ? 'available' : 'idle', release?.version);
        return true;
      }, () => false).finally(() => { this.pendingCheck = null; });
    }
    return this.pendingCheck;
  }
  async click() {
    if (this.userClick || this.stopped) return;
    this.userClick = true;
    try {
      if (!this.release || this.pendingCheck) {
        this.show('checking');
        const reachedGitHub = await this.check();
        if (this.stopped) return;
        if (!this.release) {
          this.show(reachedGitHub ? 'current' : 'offline');
          return;
        }
      }
      await this.install();
    } finally { this.userClick = false; }
  }
  async install() {
    const release = this.release;
    this.installing = true;
    this.show('installing', release.version);
    let dir;
    try {
      const launcher = await download(releases + 'download/v' + release.version + '/MuseLauncher.exe', 4000000, this.request);
      if (this.stopped) return;
      if (launcher.length < 2 || launcher.readUInt16LE(0) !== 0x5a4d || createHash('sha256').update(launcher).digest('hex') !== release.launcherSha256) {
        throw Error('O launcher não passou na verificação.');
      }
      const cache = path.join(process.env.LOCALAPPDATA, 'MuseWindows', 'updates');
      await fs.mkdir(cache, { recursive: true });
      dir = await fs.mkdtemp(path.join(cache, 'stage-'));
      const file = path.join(dir, 'MuseLauncher.exe');
      await fs.writeFile(file, launcher, { flag: 'wx' });
      if (this.stopped) {
        await fs.rm(dir, { recursive: true, force: true });
        return;
      }
      const args = ['--wait-for', String(process.pid)];
      if (this.workbench) args.push('--workbench', this.workbench);
      if (this.mcp) args.push('--mcp');
      const child = spawn(file, args, { cwd: dir, detached: true, stdio: 'ignore', windowsHide: true });
      await new Promise((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
      });
      child.unref();
      this.app.quit();
    } catch {
      if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      this.show('failed', release.version);
    } finally { this.installing = false; }
  }
}

module.exports = { MuseUpdater, latest, isNewer };
