import * as spotify from './lib/spotify.js';
import { parseLrc, plainToLines } from './lib/lrc.js';
import { alignChordsToLines, activeLineIndex, chordRow } from './lib/align.js';
import { transposeChord, chordSvg } from './lib/theory.js';

const $ = (id) => document.getElementById(id);
const state = { config: null, track: null, lines: [], chords: [], aligned: [], pollTimer: null, anchor: null, shift: 0 };

init().catch(showError);

async function init() {
  state.config = await fetch('/api/config').then((r) => r.json());
  renderSetupNotice();
  if (!state.config.spotifyClientId) return;

  spotify.configureSpotify(state.config.spotifyClientId, state.config.spotifyRedirectUri);
  await spotify.handleRedirect();
  renderAuth();
  if (spotify.isLoggedIn()) $('picker').hidden = false;

  $('searchForm').addEventListener('submit', onSearch);
  $('nowPlaying').addEventListener('click', onNowPlaying);
  $('analyzeForm').addEventListener('submit', onAnalyze);
  $('follow').addEventListener('change', () => (state.anchor = null));
  $('up').addEventListener('click', () => setShift(state.shift + 1));
  $('down').addEventListener('click', () => setShift(state.shift - 1));
  $('reset').addEventListener('click', () => setShift(0));
  $('showDiagrams').checked = localStorage.getItem('showDiagrams') !== '0';
  $('showDiagrams').addEventListener('change', () => {
    localStorage.setItem('showDiagrams', $('showDiagrams').checked ? '1' : '0');
    renderDiagrams();
  });
}

function renderSetupNotice() {
  const missing = state.config.missing;
  if (!missing.length) return;
  const el = $('setup');
  el.hidden = false;
  el.innerHTML =
    `<strong>Falta configuración:</strong> ${missing.map((m) => `<code>${m}</code>`).join(', ')}. ` +
    'Agrégalas en el archivo <code>.env</code> y reinicia el servidor (ver README). ' +
    (state.config.spotifyClientId ? 'Mientras tanto puedes ver letras, pero no detectar acordes.' : '');
}

function renderAuth() {
  const el = $('auth');
  el.innerHTML = '';
  const btn = document.createElement('button');
  if (spotify.isLoggedIn()) {
    btn.textContent = 'Salir';
    btn.className = 'secondary';
    btn.onclick = () => {
      spotify.logout();
      location.reload();
    };
  } else {
    btn.textContent = 'Conectar con Spotify';
    btn.onclick = () => spotify.login().catch(showError);
  }
  el.append(btn);
}

async function onSearch(e) {
  e.preventDefault();
  const q = $('q').value.trim();
  if (!q) return;
  const ul = $('results');
  ul.innerHTML = '<li class="muted">Buscando…</li>';
  try {
    const tracks = await spotify.searchTracks(q);
    ul.innerHTML = '';
    $('resultsHead').hidden = tracks.length === 0;
    renderLogo($('resultsHead').querySelector('.spotify-logo-slot'));
    for (const t of tracks) {
      const li = document.createElement('li');
      li.innerHTML =
        `${t.image ? `<img class="artwork-sm" src="${t.image}" alt="" />` : ''}` +
        `<div class="grow meta"><div class="ellipsis" title="${esc(t.name)}">${esc(t.name)}</div>` +
        `<div class="muted small ellipsis" title="${esc(t.artist)}">${esc(t.artist)}</div></div>` +
        (t.spotifyUrl ? `<a class="listen small" href="${t.spotifyUrl}" target="_blank" rel="noopener">OPEN SPOTIFY</a>` : '');
      li.onclick = (ev) => {
        if (ev.target.closest('a')) return;
        selectTrack(t, { follow: false });
      };
      ul.append(li);
    }
    if (!tracks.length) ul.innerHTML = '<li class="muted">Sin resultados</li>';
  } catch (err) {
    showError(err);
  }
}

async function onNowPlaying() {
  try {
    const now = await spotify.currentlyPlaying();
    if (!now) return alert('No hay ninguna canción sonando en Spotify ahora.');
    await selectTrack(now.track, { follow: true });
  } catch (err) {
    showError(err);
  }
}

async function selectTrack(track, { follow }) {
  state.track = track;
  state.lines = [];
  state.chords = [];
  $('results').innerHTML = '';
  $('resultsHead').hidden = true;
  $('song').hidden = false;
  $('cover').src = track.imageLarge || track.image || '';
  $('cover').hidden = !(track.imageLarge || track.image);
  setLink($('title'), track.name, track.spotifyUrl);
  setLink($('artist'), track.artist, track.artistUrl || track.spotifyUrl);
  renderSpotifyAttribution($('openSpotify'), track);
  $('key').textContent = '';
  $('follow').checked = follow;
  $('lyrics').innerHTML = '<p class="muted">Cargando letra…</p>';
  state.shift = Number(localStorage.getItem(`shift:${track.id}`)) || 0;

  await Promise.all([loadLyrics(track), loadChords(track)]);
  render();
  startFollowing();
}

async function loadLyrics(t) {
  const params = new URLSearchParams({ track: t.name, artist: t.mainArtist, album: t.album || '', duration: String(t.durationSec) });
  const res = await fetch(`/api/lyrics?${params}`);
  const data = await res.json();
  if (!res.ok) {
    state.lines = [{ time: null, text: data.error || 'No encontramos la letra.' }];
    $('lyricsSource').textContent = '';
    return;
  }
  state.lines = data.syncedLyrics ? parseLrc(data.syncedLyrics) : plainToLines(data.plainLyrics);
  if (data.instrumental) state.lines = [{ time: null, text: '(Instrumental)' }];
  $('lyricsSource').textContent = `Letra: ${data.source}${data.syncedLyrics ? ' (sincronizada)' : ' (sin tiempos: los acordes no se pueden ubicar en la letra)'}`;
}

async function loadChords(t) {
  const status = $('chordsStatus');
  const form = $('analyzeForm');
  const res = await fetch(`/api/chords/${t.id}`);
  if (res.ok) {
    const data = await res.json();
    state.chords = data.chords;
    $('key').textContent = data.key ? `Tonalidad: ${data.key}` : '';
    status.textContent = `Acordes detectados con Moises (${data.chords.length} cambios).`;
    form.hidden = true;
    return;
  }
  if (!state.config.musicAiReady) {
    status.textContent = 'Para ver acordes falta configurar la clave de Moises (MUSICAI_API_KEY) y el workflow de acordes.';
    form.hidden = true;
    return;
  }
  status.textContent = 'Todavía no hay acordes para esta canción. Spotify no comparte el audio, así que súbelo tú una vez y quedará guardado.';
  form.hidden = false;
}

async function onAnalyze(e) {
  e.preventDefault();
  const file = $('audio').files[0];
  if (!file || !state.track) return;
  const trackId = state.track.id;
  const status = $('chordsStatus');
  $('analyzeForm').hidden = true;
  status.textContent = 'Subiendo audio a Moises…';
  try {
    const fd = new FormData();
    fd.append('audio', file);
    const res = await fetch(`/api/chords/${trackId}/analyze`, { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    status.textContent = 'Analizando acordes (puede tardar uno o dos minutos)…';
    await pollJob(data.jobId, trackId);
    if (state.track?.id === trackId) {
      await loadChords(state.track);
      render();
    }
  } catch (err) {
    status.textContent = `Error: ${err.message}`;
    $('analyzeForm').hidden = false;
  }
}

async function pollJob(jobId, trackId) {
  for (;;) {
    await sleep(4000);
    const res = await fetch(`/api/jobs/${jobId}?trackId=${trackId}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    if (data.status === 'SUCCEEDED') return data;
    if (data.status === 'FAILED') throw new Error(data.error?.message || 'Moises no pudo analizar el audio');
  }
}

// Cambia el tono en semitonos y lo recuerda por canción. Se mantiene entre
// -5 y +6, porque 12 semitonos es el mismo acorde (+7 equivale a -5).
function setShift(n) {
  const m = ((n % 12) + 12) % 12;
  state.shift = m > 6 ? m - 12 : m;
  if (state.track) localStorage.setItem(`shift:${state.track.id}`, String(state.shift));
  render();
}

function shiftedChords() {
  return state.chords.map((c) => ({ ...c, chord: transposeChord(c.chord, state.shift) }));
}

function renderTools() {
  const has = state.chords.length > 0;
  $('tools').hidden = !has;
  $('shift').textContent = state.shift > 0 ? `+${state.shift}` : String(state.shift);
  $('reset').hidden = state.shift === 0;
}

// Diagramas de guitarra de los acordes de la canción, en orden de aparición.
function renderDiagrams() {
  const box = $('diagrams');
  if (!$('showDiagrams').checked || !state.chords.length) {
    box.innerHTML = '';
    return;
  }
  const unique = [...new Set(shiftedChords().map((c) => c.chord.split('/')[0]))];
  box.innerHTML = unique.map(chordSvg).join('');
}

function render() {
  renderTools();
  renderDiagrams();
  state.aligned = alignChordsToLines(state.lines, shiftedChords());
  const box = $('lyrics');
  box.innerHTML = '';
  state.aligned.forEach((line, i) => {
    const div = document.createElement('div');
    div.className = 'line';
    div.dataset.i = i;
    const row = chordRow(line);
    if (row) {
      const c = document.createElement('div');
      c.className = 'chords';
      c.textContent = row;
      div.append(c);
    }
    const t = document.createElement('div');
    t.className = 'text';
    t.textContent = line.text || ' ';
    div.append(t);
    box.append(div);
  });
}

// Consulta Spotify cada pocos segundos para saber en qué parte va la canción
// y resalta la línea que se está cantando.
function startFollowing() {
  clearInterval(state.pollTimer);
  state.anchor = null;
  state.pollTimer = setInterval(tick, 500);
}

// Cada cuánto consultar a Spotify: más seguido si suena, menos si está en pausa,
// para cuidar la cuota de la app.
const SYNC_PLAYING_MS = 5000;
const SYNC_PAUSED_MS = 15000;
let lastSync = 0;
let syncing = false;
async function tick() {
  if (!$('follow').checked || !state.track || syncing) return;
  if (spotify.isQuotaExceeded()) {
    $('follow').checked = false;
    return;
  }
  const every = state.anchor?.playing ? SYNC_PLAYING_MS : SYNC_PAUSED_MS;
  if (Date.now() - lastSync > every) {
    lastSync = Date.now();
    syncing = true;
    try {
      const now = await spotify.currentlyPlaying();
      if (now && now.track.id !== state.track.id) {
        await selectTrack(now.track, { follow: true });
        return;
      }
      state.anchor = now ? { progress: now.progressSec, at: Date.now(), playing: now.isPlaying } : null;
    } catch (err) {
      // Un corte de red momentáneo no detiene el seguimiento; un error de Spotify sí.
      if (err instanceof spotify.SpotifyError) {
        $('follow').checked = false;
        showError(err);
      }
    } finally {
      syncing = false;
    }
  }
  if (!state.anchor) return;
  const t = state.anchor.progress + (state.anchor.playing ? (Date.now() - state.anchor.at) / 1000 : 0);
  highlight(activeLineIndex(state.aligned, t));
}

let lastActive = -2;
function highlight(idx) {
  if (idx === lastActive) return;
  lastActive = idx;
  for (const el of $('lyrics').children) {
    const i = Number(el.dataset.i);
    el.classList.toggle('active', i === idx);
    el.classList.toggle('past', i < idx);
  }
  $('lyrics').children[idx]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

// Atribución a Spotify, según sus pautas de diseño: logo completo (icono +
// palabra) en blanco sobre fondo oscuro, de al menos 70 px de ancho y con zona
// libre alrededor, más un enlace "LISTEN ON SPOTIFY" a la canción.
const LOGO_SRC = '/assets/spotify-logo-white.png';

function renderLogo(el) {
  el.innerHTML = '';
  const img = document.createElement('img');
  img.src = LOGO_SRC;
  img.alt = 'Spotify';
  img.className = 'spotify-logo';
  img.onerror = () => {
    // Sin el archivo oficial no dibujamos un logo propio: queda el nombre en texto.
    const span = document.createElement('span');
    span.className = 'spotify-wordmark-fallback';
    span.textContent = 'Spotify';
    img.replaceWith(span);
  };
  el.append(img);
}

function renderSpotifyAttribution(el, track) {
  el.innerHTML = '';
  el.className = 'spotify-attr';
  const logo = document.createElement('div');
  renderLogo(logo);
  el.append(logo);
  if (track.spotifyUrl) {
    const a = document.createElement('a');
    a.href = track.spotifyUrl;
    a.target = '_blank';
    a.rel = 'noopener';
    a.className = 'listen';
    a.textContent = 'LISTEN ON SPOTIFY';
    el.append(a);
  }
}

// Los metadatos de Spotify (canción, artista) siempre enlazan de vuelta a Spotify.
function setLink(a, text, href) {
  a.textContent = text;
  a.title = text;
  if (href) a.href = href;
  else a.removeAttribute('href');
}

function showError(err) {
  console.error(err);
  const el = $('setup');
  el.hidden = false;
  el.textContent = err.message || String(err);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
