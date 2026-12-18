import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Entorno mínimo de navegador para public/lib/spotify.js.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.setTimeout = ((orig) => (fn, ms) => orig(fn, 0))(globalThis.setTimeout);

const spotify = await import('../public/lib/spotify.js');
spotify.configureSpotify('cid', 'http://127.0.0.1:8888/callback');

function login() {
  localStorage.setItem('spotify_token', JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: Date.now() + 1e6 }));
}
function respond(...responses) {
  let i = 0;
  return mock.method(globalThis, 'fetch', async () => {
    const [status, body, headers] = responses[Math.min(i++, responses.length - 1)];
    return new Response(body == null ? null : JSON.stringify(body), { status, headers });
  });
}

beforeEach(() => {
  store.clear();
  mock.restoreAll();
  login();
});

test('search pide solo tracks con limit 10 (máximo de la spec)', async () => {
  const m = respond([200, { tracks: { items: [] } }]);
  await spotify.searchTracks('x'.repeat(400));
  const url = new URL(m.mock.calls[0].arguments[0]);
  assert.equal(url.pathname, '/v1/search');
  assert.equal(url.searchParams.get('limit'), '10');
  assert.equal(url.searchParams.get('q').length, 250);
});

test('429 con Retry-After reintenta', async () => {
  const m = respond([429, { error: { status: 429, message: 'slow' } }, { 'Retry-After': '1' }], [200, { tracks: { items: [] } }]);
  await spotify.searchTracks('x');
  assert.equal(m.mock.calls.length, 2);
});

test('403 explica las causas probables', async () => {
  respond([403, { error: { status: 403, message: 'Forbidden' } }]);
  await assert.rejects(spotify.searchTracks('x'), /User Management.*Premium/s);
});

test('401 renueva el token una vez y reintenta', async () => {
  const m = respond(
    [401, { error: { status: 401, message: 'expired' } }],
    [200, { access_token: 'b', expires_in: 3600 }],
    [200, { tracks: { items: [] } }],
  );
  await spotify.searchTracks('x');
  assert.equal(m.mock.calls.length, 3);
  assert.match(String(m.mock.calls[1].arguments[0]), /accounts\.spotify\.com\/api\/token/);
});

test('currentlyPlaying ignora archivos locales y 204', async () => {
  respond([204, null]);
  assert.equal(await spotify.currentlyPlaying(), null);
  respond([200, { currently_playing_type: 'track', is_playing: true, progress_ms: 1000, item: { id: null, name: 'local', artists: [], duration_ms: 1 } }]);
  assert.equal(await spotify.currentlyPlaying(), null);
});

// Debe ir al final: deja el módulo bloqueado por cuota.
test('429 QUOTA_EXCEEDED no reintenta y bloquea nuevas llamadas', async () => {
  const m = respond([429, { error: { status: 429, message: 'quota', reason: 'QUOTA_EXCEEDED' } }]);
  await assert.rejects(spotify.searchTracks('x'), (e) => e.quota === true);
  await assert.rejects(spotify.searchTracks('x'), (e) => e.quota === true);
  assert.equal(m.mock.calls.length, 1);
  assert.equal(spotify.isQuotaExceeded(), true);
});
