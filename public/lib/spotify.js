// Login de Spotify con "Authorization Code + PKCE", todo en el navegador.
// No necesita el client secret. Guarda el token en localStorage.
//
// Pensado para una app de nivel "Personal" de la Web API. Solo usa endpoints
// de la spec Personal: GET /search y GET /me/player/currently-playing.

// Único permiso necesario: ver qué canción suena y en qué segundo va.
const SCOPES = 'user-read-currently-playing';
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

export class SpotifyError extends Error {
  constructor(message, { status, quota = false } = {}) {
    super(message);
    this.status = status;
    this.quota = quota;
  }
}

async function tokenRequest(body) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) {
    // Si falla el refresh (token revocado o vencido), hay que volver a autorizar.
    logout();
    throw new SpotifyError('Tu sesión de Spotify ya no es válida. Vuelve a conectar con Spotify.', { status: res.status });
  }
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
  if (!t) throw new SpotifyError('No has iniciado sesión en Spotify.');
  if (Date.now() < t.expires_at) return t.access_token;
  if (!t.refresh_token) {
    logout();
    throw new SpotifyError('Tu sesión de Spotify expiró. Vuelve a conectar con Spotify.');
  }
  await tokenRequest(
    new URLSearchParams({ client_id: cfg.clientId, grant_type: 'refresh_token', refresh_token: t.refresh_token }),
  );
  return JSON.parse(localStorage.getItem('spotify_token')).access_token;
}

// Si Spotify avisa que se agotó la cuota, dejamos de llamar hasta recargar la página.
let quotaExceeded = false;
export function isQuotaExceeded() {
  return quotaExceeded;
}

const MAX_RETRIES = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, attempt = 0) {
  if (quotaExceeded) throw quotaError();
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${await accessToken()}` } });
  if (res.status === 204) return null;
  if (res.ok) return res.json();

  const body = await res.json().catch(() => ({}));
  const err = body.error || {};
  switch (res.status) {
    case 401:
      // Token rechazado: intentamos una vez con un token nuevo; si no, a reconectar.
      if (attempt === 0) {
        expireToken();
        return api(path, attempt + 1);
      }
      logout();
      throw new SpotifyError('Tu sesión de Spotify expiró. Vuelve a conectar con Spotify.', { status: 401 });
    case 403:
      throw new SpotifyError(
        'Spotify negó el acceso (403). Causas probables: tu cuenta no está agregada en "User Management" de la app, ' +
          'el dueño de la app no tiene Spotify Premium, o falta un permiso (vuelve a conectar para darlo).',
        { status: 403 },
      );
    case 429: {
      if (err.reason === 'QUOTA_EXCEEDED' || body.reason === 'QUOTA_EXCEEDED') {
        quotaExceeded = true;
        throw quotaError();
      }
      if (attempt < MAX_RETRIES) {
        const wait = Number(res.headers.get('Retry-After')) || 2 ** attempt;
        await sleep(Math.min(wait, 30) * 1000);
        return api(path, attempt + 1);
      }
      throw new SpotifyError('Spotify está limitando las consultas. Espera un momento y vuelve a intentar.', { status: 429 });
    }
    case 400:
      throw new SpotifyError(`Spotify no entendió la consulta: ${err.message || 'solicitud inválida'}.`, { status: 400 });
    case 404:
      throw new SpotifyError('Spotify no encontró lo que buscabas.', { status: 404 });
    default:
      if (res.status >= 500) {
        throw new SpotifyError('Spotify tiene problemas en este momento. Intenta de nuevo en un rato.', { status: res.status });
      }
      throw new SpotifyError(`Spotify respondió con un error (${res.status}): ${err.message || 'sin detalle'}.`, { status: res.status });
  }
}

function quotaError() {
  return new SpotifyError(
    'Se agotó la cuota de consultas de tu app de Spotify. La app deja de consultar a Spotify hasta que recargues la página más tarde.',
    { status: 429, quota: true },
  );
}

function expireToken() {
  const t = JSON.parse(localStorage.getItem('spotify_token') || 'null');
  if (t) localStorage.setItem('spotify_token', JSON.stringify({ ...t, expires_at: 0 }));
}

export function simplifyTrack(t) {
  return {
    id: t.id,
    name: t.name,
    artist: t.artists.map((a) => a.name).join(', '),
    mainArtist: t.artists[0]?.name,
    album: t.album?.name,
    // Spotify entrega las carátulas de mayor a menor; usamos la más chica para
    // la lista y una mediana para la vista de la canción.
    image: t.album?.images?.at(-1)?.url,
    imageLarge: (t.album?.images?.length > 1 ? t.album.images.at(-2) : t.album?.images?.[0])?.url,
    artistUrl: t.artists[0]?.external_urls?.spotify || null,
    durationSec: t.duration_ms / 1000,
    spotifyUrl: t.external_urls?.spotify || null,
  };
}

export async function searchTracks(q) {
  const data = await api(`/search?type=track&limit=10&q=${encodeURIComponent(q.slice(0, 250))}`);
  return data.tracks.items.map(simplifyTrack);
}

// Canción que suena ahora (o null). Incluye el avance para resaltar la línea actual.
export async function currentlyPlaying() {
  const data = await api('/me/player/currently-playing');
  // Ignoramos podcasts, anuncios y archivos locales (sin id de Spotify).
  if (!data || !data.item || data.currently_playing_type !== 'track' || !data.item.id) return null;
  return { track: simplifyTrack(data.item), progressSec: (data.progress_ms ?? 0) / 1000, isPlaying: data.is_playing };
}
