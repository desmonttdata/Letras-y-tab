import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { findLyrics } from '../server/lrclib.js';
import { readChordsResult } from '../server/musicai.js';

function fakeFetch(routes) {
  return mock.method(globalThis, 'fetch', async (url) => {
    for (const [match, body, status = 200] of routes) {
      if (String(url).includes(match)) return new Response(JSON.stringify(body), { status });
    }
    return new Response('{}', { status: 404 });
  });
}

test('findLyrics usa /api/get cuando hay coincidencia', async () => {
  const m = fakeFetch([['/api/get', { trackName: 'X', artistName: 'Y', syncedLyrics: '[00:01.00]hola', plainLyrics: 'hola' }]]);
  const r = await findLyrics({ track: 'X', artist: 'Y', durationSec: 200.4 });
  assert.equal(r.syncedLyrics, '[00:01.00]hola');
  assert.match(String(m.mock.calls[0].arguments[0]), /duration=200/);
  m.mock.restore();
});

test('findLyrics cae a /api/search y prefiere letra sincronizada', async () => {
  const m = fakeFetch([
    ['/api/get', { code: 404 }, 404],
    ['/api/search', [{ trackName: 'a', duration: 100, plainLyrics: 'p' }, { trackName: 'b', duration: 201, syncedLyrics: '[00:01.00]s' }]],
  ]);
  const r = await findLyrics({ track: 'X', artist: 'Y', durationSec: 200 });
  assert.equal(r.trackName, 'b');
  m.mock.restore();
});

test('readChordsResult descarga el JSON de acordes y la tonalidad', async () => {
  const m = fakeFetch([['chords.json', [{ start: 0, end: 1, chord: 'C:maj' }]]]);
  const r = await readChordsResult({ chords: 'https://cdn.example/chords.json', key: 'C Major' });
  assert.deepEqual(r.raw, [{ start: 0, end: 1, chord: 'C:maj' }]);
  assert.equal(r.key, 'C Major');
  m.mock.restore();
});
