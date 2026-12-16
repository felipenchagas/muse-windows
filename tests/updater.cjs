const test = require('node:test');
const assert = require('node:assert/strict');
const { MuseUpdater, latest, isNewer } = require('../app/muse-updater.cjs');

test('Compara componentes numéricos sem permitir instalação de versão anterior', () => {
  assert.equal(isNewer('1.0.10', '1.0.9'), true);
  assert.equal(isNewer('1.0.3', '1.0.4'), false);
  assert.equal(isNewer('1.0.4', '1.0.4'), false);
  assert.equal(isNewer('1.0../', '1.0.4'), false);
});

test('Retorna apenas uma versão mais recente com hash verificável', async () => {
  const digest = 'a'.repeat(64);
  const request = async () => Response.json({ version: '1.0.5', launcherSha256: digest });
  assert.deepEqual(await latest('1.0.4', request), { version: '1.0.5', launcherSha256: digest });
  assert.equal(await latest('1.0.5', request), null);
  await assert.rejects(latest('1.0.4', async () => Response.json({ version: '1.0.5' })), /verificação/);
  await assert.rejects(latest('1.0.4', async () => Response.redirect('https://example.com/not-github')), /Endereço/);
});

test('Um clique durante a consulta inicia a instalação assim que a versão fica disponível', async () => {
  let reply, requests = 0, installs = 0;
  const request = () => { requests++; return new Promise(resolve => { reply = resolve; }); };
  const win = { isDestroyed: () => false, webContents: { isDestroyed: () => false, getURL: () => 'https://muse.ai/', send() {} } };
  const updater = new MuseUpdater({ win, version: '1.0.7', request });
  updater.install = async () => { installs++; };
  const check = updater.check();
  const click = updater.click();
  const duplicateClick = updater.click();
  reply(Response.json({ version: '1.0.8', launcherSha256: 'a'.repeat(64) }));
  await Promise.all([check, click, duplicateClick]);
  assert.equal(requests, 1);
  assert.equal(installs, 1);
});

test('Fechar o app durante a consulta cancela a atualização solicitada', async () => {
  let reply, installed = false;
  const request = () => new Promise(resolve => { reply = resolve; });
  const win = { isDestroyed: () => true };
  const updater = new MuseUpdater({ win, version: '1.0.7', request });
  updater.install = async () => { installed = true; };
  const click = updater.click();
  updater.stop();
  reply(Response.json({ version: '1.0.8', launcherSha256: 'a'.repeat(64) }));
  await click;
  assert.equal(installed, false);
});
