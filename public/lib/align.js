// Une letra con tiempo y acordes: a cada línea le asigna los acordes que
// suenan mientras se canta, con su posición aproximada dentro del texto.

export function alignChordsToLines(lines, chords) {
  if (!lines.length || lines[0].time == null) {
    return lines.map((l) => ({ ...l, chords: [] }));
  }
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const start = line.time;
    const end = lines[i + 1]?.time ?? start + 8;
    const span = Math.max(end - start, 0.001);
    const inLine = [];
    for (const c of chords) {
      if (c.end <= start || c.start >= end) continue;
      // Un acorde que ya venía sonando se marca al inicio de la línea
      // (útil para saber con qué acorde arranca cada verso).
      const at = Math.max(c.start, start);
      const pos = Math.min(1, Math.max(0, (at - start) / span));
      inLine.push({ chord: c.chord, pos, time: at });
    }
    out.push({ ...line, chords: inLine });
  }
  return out;
}

// Índice de la línea activa para un tiempo dado (segundos).
export function activeLineIndex(lines, t) {
  let idx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].time != null && lines[i].time <= t) idx = i;
    else if (lines[i].time != null) break;
  }
  return idx;
}

// Arma la fila de acordes como texto monoespaciado, estilo cancionero:
//   C        G/B      Am
//   Letra de la canción aquí
// Cada acorde se ubica en la columna proporcional a su tiempo dentro de la línea,
// corrida a la derecha si chocaría con el anterior.
export function chordRow(line) {
  const width = Math.max(line.text.length, 1);
  let row = '';
  for (const { chord, pos } of line.chords || []) {
    let col = Math.round(pos * width);
    if (row.length > 0) col = Math.max(col, row.length + 1);
    row = row.padEnd(col, ' ') + chord;
  }
  return row;
}
