const assert = require('node:assert/strict');
const http = require('node:http');
const test = require('node:test');
const { createApi, MAL_REDIRECT } = require('../backend/api.cjs');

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
