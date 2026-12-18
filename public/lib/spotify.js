// Login de Spotify con "Authorization Code + PKCE", todo en el navegador.
// No necesita el client secret. Guarda el token en localStorage.

const SCOPES = 'user-read-currently-playing user-read-playback-state';
const AUTH_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const API = 'https://api.spotify.com/v1';

let cfg = null;

export function configureSpotify(clientId, redirectUri) {
  cfg = { clientId, redirectUri };
}

function randomString(len = 64) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]).join('');
}

async function challengeFrom(verifier) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function login() {
  const verifier = randomString();
  const state = randomString(16);
  sessionStorage.setItem('pkce_verifier', verifier);
  sessionStorage.setItem('pkce_state', state);
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: 'code',
    redirect_uri: cfg.redirectUri,
    scope: SCOPES,
    code_challenge_method: 'S256',
    code_challenge: await challengeFrom(verifier),
    state,
  });
  location.href = `${AUTH_URL}?${params}`;
}

// Si volvemos de Spotify con ?code=..., cambia el código por un token.
export async function handleRedirect() {
  const url = new URL(location.href);
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');
  if (!code && !error) return false;
  history.replaceState({}, '', '/');
  if (error) throw new Error(`Spotify rechazó el login: ${error}`);
  if (url.searchParams.get('state') !== sessionStorage.getItem('pkce_state')) {
    throw new Error('El estado del login no coincide; intenta de nuevo.');
  }
  const body = new URLSearchParams({
    client_id: cfg.clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: cfg.redirectUri,
    code_verifier: sessionStorage.getItem('pkce_verifier'),
  });
  await tokenRequest(body);
  return true;
}

async function tokenRequest(body) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) throw new Error(`Error de token de Spotify (${res.status})`);
  const t = await res.json();
  const prev = JSON.parse(localStorage.getItem('spotify_token') || '{}');
  localStorage.setItem(
    'spotify_token',
    JSON.stringify({
      access_token: t.access_token,
      refresh_token: t.refresh_token || prev.refresh_token,
      expires_at: Date.now() + (t.expires_in - 60) * 1000,
    }),
  );
}

export function isLoggedIn() {
  return Boolean(localStorage.getItem('spotify_token'));
}

export function logout() {
  localStorage.removeItem('spotify_token');
}

async function accessToken() {
  const t = JSON.parse(localStorage.getItem('spotify_token') || 'null');
  if (!t) throw new Error('No has iniciado sesión en Spotify');
  if (Date.now() < t.expires_at) return t.access_token;
  await tokenRequest(
    new URLSearchParams({ client_id: cfg.clientId, grant_type: 'refresh_token', refresh_token: t.refresh_token }),
  );
  return JSON.parse(localStorage.getItem('spotify_token')).access_token;
}

async function api(path) {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${await accessToken()}` } });
  if (res.status === 204) return null;
  if (res.status === 401) {
    logout();
    throw new Error('La sesión de Spotify expiró; vuelve a conectar.');
  }
  if (!res.ok) throw new Error(`Spotify respondió ${res.status}`);
  return res.json();
}

export function simplifyTrack(t) {
  return {
    id: t.id,
    name: t.name,
    artist: t.artists.map((a) => a.name).join(', '),
    mainArtist: t.artists[0]?.name,
    album: t.album?.name,
    image: t.album?.images?.at(-1)?.url,
    durationSec: t.duration_ms / 1000,
  };
}

export async function searchTracks(q) {
  const data = await api(`/search?type=track&limit=10&q=${encodeURIComponent(q)}`);
  return data.tracks.items.map(simplifyTrack);
}

// Canción que suena ahora (o null). Incluye el avance para resaltar la línea actual.
export async function currentlyPlaying() {
  const data = await api('/me/player/currently-playing');
  if (!data || !data.item || data.currently_playing_type !== 'track') return null;
  return { track: simplifyTrack(data.item), progressSec: data.progress_ms / 1000, isPlaying: data.is_playing };
}
