// Caché simple en disco: guarda los acordes ya analizados por canción de Spotify,
// para no pagar dos veces el análisis de la misma canción.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const DIR = path.resolve(process.env.DATA_DIR || 'data', 'chords');

function file(trackId) {
  if (!/^[A-Za-z0-9]+$/.test(trackId)) throw new Error('trackId inválido');
  return path.join(DIR, `${trackId}.json`);
}

export async function getCached(trackId) {
  try {
    return JSON.parse(await readFile(file(trackId), 'utf8'));
  } catch {
    return null;
  }
}

export async function setCached(trackId, value) {
  await mkdir(DIR, { recursive: true });
  await writeFile(file(trackId), JSON.stringify(value, null, 2));
}
