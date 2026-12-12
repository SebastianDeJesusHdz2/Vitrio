const assert = require('node:assert/strict');
const test = require('node:test');
const { collectApiKeys,encryptApiKeys,decryptApiKeys,applyApiKeys } = require('../backend/api-key-backup.cjs');

test('A portable keys file excludes OAuth sessions and authenticates ciphertext', async () => {
  const vault = new Map([
    ['igdbSecret','fixture-igdb-secret'],
    ['malClient','fixture-mal-client'],
    ['malToken',{access:'fixture-session-token'}],
    ['credentialsPath','fixture-profile'],
  ]);
  const password = 'contraseña de prueba 2026';
  const values = collectApiKeys(vault);
  const archive = await encryptApiKeys(values,password);
  assert.doesNotMatch(archive,/fixture|malToken|igdbSecret/);
  assert.deepEqual(await decryptApiKeys(archive,password),{igdbSecret:'fixture-igdb-secret',malClient:'fixture-mal-client'});
  await assert.rejects(decryptApiKeys(archive,'contraseña equivocada'),/contraseña es incorrecta/);
  const tampered = JSON.parse(archive);
  const changed = Buffer.from(tampered.tag,'base64');
  changed[0] ^= 1;
  tampered.tag = changed.toString('base64');
  await assert.rejects(decryptApiKeys(JSON.stringify(tampered),password),/archivo está dañado/);
  await assert.rejects(encryptApiKeys(values,'short'),/12 y 256/);
  await assert.rejects(encryptApiKeys({malToken:'fixture-token'},password),/no compatibles/);
  await assert.rejects(decryptApiKeys(JSON.stringify(values),password),/archivo de claves exportado/);
});

test('Import merges keys in a single save and drops a MAL token only if its own credentials change', () => {
  let writes = 0;
  const keys = {malClient:'fixture-client',malToken:{access:'fixture-session'},tmdb:'fixture-tmdb'};
  const vault = {
    get:(name)=>keys[name],
    setMany:(changes)=>{ writes++; Object.assign(keys,changes); },
  };
  assert.equal(applyApiKeys(vault,{igdbClient:'fixture-igdb'}),false);
  assert.equal(keys.malToken.access,'fixture-session');
  assert.equal(keys.tmdb,'fixture-tmdb');
  assert.equal(applyApiKeys(vault,{malClient:'fixture-other',malSecret:'fixture-secret'}),true);
  assert.equal(keys.malToken,null);
  assert.equal(keys.igdbClient,'fixture-igdb');
  assert.equal(writes,2);
});
