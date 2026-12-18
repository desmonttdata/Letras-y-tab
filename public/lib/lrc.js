// Convierte letras en formato LRC ("[01:23.45] texto") en una lista de líneas con tiempo.
// Si no hay marcas de tiempo, devuelve líneas con time = null.

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

export function parseLrc(text) {
  if (!text) return [];
  const lines = [];
  for (const raw of text.split(/\r?\n/)) {
    const tags = [...raw.matchAll(TIME_TAG)];
    if (tags.length === 0) continue;
    const lyric = raw.replace(TIME_TAG, '').trim();
    for (const [, mm, ss, frac = '0'] of tags) {
      const seconds = Number(mm) * 60 + Number(ss) + Number(frac.padEnd(3, '0')) / 1000;
      lines.push({ time: seconds, text: lyric });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

export function plainToLines(text) {
  if (!text) return [];
  return text.split(/\r?\n/).map((t) => ({ time: null, text: t.trim() }));
}
