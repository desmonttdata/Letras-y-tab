import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectChords } from '../server/chord-detect.js';

// Genera un WAV con una progresión de acordes (tonos con armónicos).
function synthWav(progression, secondsEach = 2, rate = 22050) {
  const per = rate * secondsEach;
  const n = per * progression.length;
  const out = Buffer.alloc(44 + n * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + n * 2, 4); out.write('WAVE', 8);
  out.write('fmt ', 12); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(n * 2, 40);
  progression.forEach((notes, c) => {
    for (let i = 0; i < per; i++) {
      const t = i / rate;
      let s = 0;
      for (const m of notes) {
        const f = 440 * 2 ** ((m - 69) / 12);
        for (let h = 1; h <= 4; h++) s += Math.sin(2 * Math.PI * f * h * t) / h;
      }
      const v = 0.08 * s * Math.min(1, i / 500) * Math.exp(-t * 0.8);
      out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + (c * per + i) * 2);
    }
  });
  return out;
}

test('detecta una progresión C G Am F y su tonalidad', async () => {
  const C = [48, 52, 55, 60], G = [43, 47, 50, 55], Am = [45, 48, 52, 57], F = [41, 45, 48, 53];
  const wav = synthWav([C, G, Am, F, C, G, Am, F]);
  const { key, chords } = await detectChords(wav);
  assert.deepEqual(chords.map((c) => c.chord), ['C', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F']);
  assert.equal(key, 'C mayor');
  // Los cambios caen cerca de cada 2 segundos.
  chords.slice(1).forEach((c, i) => assert.ok(Math.abs(c.start - 2 * (i + 1)) < 0.5, `cambio ${i + 1} en ${c.start}`));
});

test('distingue menores con sostenido (F#m, C#m)', async () => {
  const Fsm = [42, 45, 49, 54], Csm = [49, 52, 56, 61], E = [40, 44, 47, 52];
  const { chords } = await detectChords(synthWav([Fsm, Csm, E]));
  assert.deepEqual(chords.map((c) => c.chord), ['F#m', 'C#m', 'E']);
});

test('un archivo que no es audio da error', async () => {
  await assert.rejects(detectChords(Buffer.from('esto no es audio')));
});
