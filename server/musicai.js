// Cliente mínimo de la API de Moises / Music AI (https://music.ai/docs/api/reference).
// Flujo: pedir URL de subida -> subir audio -> crear job con el workflow de acordes
// -> consultar estado -> leer el resultado de acordes.
const BASE = 'https://api.music.ai/v1';

export function musicAiConfigured() {
  return Boolean(process.env.MUSICAI_API_KEY && process.env.MUSICAI_CHORDS_WORKFLOW);
}

function headers(extra = {}) {
  return { Authorization: process.env.MUSICAI_API_KEY, ...extra };
}

async function call(path, init = {}) {
  const res = await fetch(`${BASE}${path}`, { ...init, headers: headers(init.headers) });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Music AI ${init.method || 'GET'} ${path} -> ${res.status} ${body.slice(0, 200)}`);
  }
  return res.json();
}

export async function uploadAudio(buffer, contentType = 'application/octet-stream') {
  const { uploadUrl, downloadUrl } = await call('/upload');
  const put = await fetch(uploadUrl, { method: 'PUT', body: buffer, headers: { 'Content-Type': contentType } });
  if (!put.ok) throw new Error(`Error subiendo audio a Music AI: ${put.status}`);
  return downloadUrl;
}

export async function createChordsJob(inputUrl, name) {
  const { id } = await call('/job', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: name || 'letras-y-tab chords',
      workflow: process.env.MUSICAI_CHORDS_WORKFLOW,
      params: { inputUrl },
    }),
  });
  return id;
}

export async function getJob(id) {
  return call(`/job/${encodeURIComponent(id)}`);
}

// El resultado de un job es un objeto { nombreSalida: valor }. Según cómo se
// configure el workflow, la salida de acordes puede venir como URL a un JSON
// o como valor directo. Buscamos la que parezca de acordes.
export async function readChordsResult(result) {
  if (!result) return { raw: null, key: null };
  const entries = Object.entries(result);
  const chordEntry =
    entries.find(([k]) => /chord/i.test(k)) || entries.find(([, v]) => typeof v === 'string' && /\.json/i.test(v));
  const keyEntry = entries.find(([k]) => /^key$|root.?key/i.test(k));

  let raw = chordEntry?.[1] ?? null;
  if (typeof raw === 'string' && /^https?:\/\//.test(raw)) {
    const res = await fetch(raw);
    if (!res.ok) throw new Error(`No se pudo descargar el resultado de acordes: ${res.status}`);
    raw = await res.json();
  } else if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      /* dejar tal cual */
    }
  }

  let key = keyEntry?.[1] ?? null;
  if (typeof key === 'string' && /^https?:\/\//.test(key)) {
    key = await fetch(key).then((r) => r.text()).catch(() => null);
  }
  return { raw, key };
}
