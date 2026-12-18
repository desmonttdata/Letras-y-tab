// Letras desde LRCLIB (https://lrclib.net): API pública y gratuita, sin clave.
const BASE = 'https://lrclib.net/api';
const HEADERS = { 'User-Agent': 'letras-y-tab/0.1 (https://github.com/desmonttdata/letras-y-tab)' };

export async function findLyrics({ track, artist, album, durationSec }) {
  const params = new URLSearchParams({ track_name: track, artist_name: artist });
  if (album) params.set('album_name', album);
  if (durationSec) params.set('duration', String(Math.round(durationSec)));

  let res = await fetch(`${BASE}/get?${params}`, { headers: HEADERS });
  if (res.ok) return shape(await res.json());

  // Si no hay coincidencia exacta, intenta una búsqueda más flexible.
  const q = new URLSearchParams({ track_name: track, artist_name: artist });
  res = await fetch(`${BASE}/search?${q}`, { headers: HEADERS });
  if (!res.ok) throw new Error(`LRCLIB respondió ${res.status}`);
  const results = await res.json();
  if (!results.length) return null;
  const best =
    results.find((r) => r.syncedLyrics && durationSec && Math.abs(r.duration - durationSec) < 3) ||
    results.find((r) => r.syncedLyrics) ||
    results[0];
  return shape(best);
}

function shape(r) {
  return {
    source: 'LRCLIB',
    trackName: r.trackName,
    artistName: r.artistName,
    instrumental: !!r.instrumental,
    syncedLyrics: r.syncedLyrics || null,
    plainLyrics: r.plainLyrics || null,
  };
}
