const test = require('node:test');
const assert = require('node:assert/strict');
const { latest, isNewer } = require('../app/muse-updater.cjs');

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
