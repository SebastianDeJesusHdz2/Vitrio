const assert = require('node:assert/strict');
const http = require('node:http');
const test = require('node:test');
const { createApi, MAL_REDIRECT } = require('../backend/api.cjs');
const { openStore } = require('../backend/store.cjs');

test('MyAnimeList search uses the catalog ID and a new anime can sync during the manual cooldown', async () => {
  const store = openStore(':memory:');
  const secrets = new Map([['malClient', 'fixture-client']]);
  const node = { id: 41, title: 'Anime de prueba', num_episodes: 10 };
  const requests = [];
  const api = createApi(store, secrets, () => {}, async (url, options) => {
    const endpoint = new URL(url);
    requests.push([endpoint.pathname, options, endpoint.searchParams.get('q')]);
    if (endpoint.pathname === '/v2/anime') return Response.json({ data: [{ node }] });
    if (options.method === 'PATCH') return Response.json({ status: 'watching', score: 8, num_episodes_watched: 3 });
    return Response.json({ data: [] });
  });

  const { data: [result] } = await api.search('anime', node.title);
  assert.equal(result.externalId, '41');
  assert.equal(requests[0][1].headers['X-MAL-CLIENT-ID'], 'fixture-client');
  assert.equal(requests[0][2], node.title);
  secrets.set('malToken', { account: '42', name: 'Fixture', access: 'fixture-access', expiry: Date.now() + 3600000 });
  await api.search('anime', 'otro título');
  assert.equal(requests[1][1].headers.Authorization, 'Bearer fixture-access');
  store.put('config', 'malSync', { account: '42', at: Date.now() });

  const item = store.saveItem({ ...result, status: 'watching', score: 8, watched: 3 });
  api.saveProgress(item);
  assert.equal((await api.sync(true)).pushed, 1);
  assert.equal(item.id, 'anime:mal:41');
  assert.equal(requests[3][0], '/v2/anime/41/my_list_status');
  assert.equal(requests[3][1].body.get('num_watched_episodes'), '3');
  assert.deepEqual(store.all('pending'), []);
});

test('MyAnimeList Web sends the secret only to the token endpoint for both grants', async ({ mock }) => {
  const data = new Map();
  const secrets = new Map([['malClient', 'fixture-client'], ['malSecret', 'fixture-secret']]);
  const grants = [];
  const store = {
    settings: () => ({}),
    get: (table, id) => data.get(table + ':' + id),
    put: (table, id, value) => data.set(table + ':' + id, value),
    remove: (table, id) => data.delete(table + ':' + id),
    all: () => [],
    transaction: (callback) => callback(),
  };
  let receiveCallback;
  mock.method(http, 'createServer', (receive) => {
    receiveCallback = receive;
    return {
      once() {},
      close() {},
      listen(port, host, ready) {
        assert.equal(`http://${host}:${port}/callback`, MAL_REDIRECT);
        ready();
      },
    };
  });
  let challenge;
  const api = createApi(store, secrets, async (link) => {
    const auth = new URL(link);
    assert.equal(auth.origin + auth.pathname, 'https://myanimelist.net/v1/oauth2/authorize');
    assert.equal(auth.searchParams.has('client_secret'), false);
    assert.equal(auth.searchParams.get('redirect_uri'), MAL_REDIRECT);
    assert.equal(auth.searchParams.get('code_challenge_method'), 'plain');
    challenge = auth.searchParams.get('code_challenge');
    assert.match(challenge, /^[\w-]{43,128}$/);
    const callback = new URL(MAL_REDIRECT);
    callback.search = new URLSearchParams({ code: 'fixture-code', state: auth.searchParams.get('state') });
    receiveCallback({ url: callback.pathname + callback.search }, {
      writeHead(status) { assert.equal(status, 200); return this; },
      end() {},
    });
  }, async (url, options) => {
    if (url === 'https://myanimelist.net/v1/oauth2/token') {
      grants.push(Object.fromEntries(options.body));
      return Response.json({ access_token: 'fixture-access', refresh_token: 'fixture-refresh', expires_in: 1 });
    }
    assert.equal(options.headers.Authorization, 'Bearer fixture-access');
    return Response.json(url.endsWith('/@me') ? { id: 42, name: 'Fixture' } : { data: [] });
  });

  assert.equal(api.credentials().malSecret, true);
  assert.deepEqual(await api.authorization(), { id: '42', name: 'Fixture' });
  await api.sync();
  assert.deepEqual(grants, [
    { client_id: 'fixture-client', client_secret: 'fixture-secret', grant_type: 'authorization_code', code: 'fixture-code', code_verifier: challenge, redirect_uri: MAL_REDIRECT },
    { client_id: 'fixture-client', client_secret: 'fixture-secret', grant_type: 'refresh_token', refresh_token: 'fixture-refresh' },
  ]);
});
