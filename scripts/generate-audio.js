/**
 * Génère 5 extraits musicaux ORIGINAUX pour le Blind Test FunZone.
 * Aucun contenu protégé : tout est synthétisé par ce script (libre de droits).
 */
const fs = require('node:fs');
const path = require('node:path');

const SR = 22050;
const OUT_DIR = path.join(__dirname, '..', 'public', 'audio', 'blindtest');
fs.mkdirSync(OUT_DIR, { recursive: true });

const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function osc(wave, phase) {
  const p = phase % 1;
  switch (wave) {
    case 'square': return p < 0.5 ? 1 : -1;
    case 'saw': return 2 * p - 1;
    case 'triangle': return 1 - 4 * Math.abs(p - 0.5);
    case 'sine':
    default: return Math.sin(2 * Math.PI * p);
  }
}

function createTrack(duration, seed) {
  const n = Math.floor(duration * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const rand = mulberry32(seed);
  return { n, L, R, rand, duration };
}

function addTone(track, { start, dur, freq, wave = 'sine', gain = 0.2, pan = 0, attack = 0.01, release = 0.08, vibrato = 0, detune = 0, decay = 0 }) {
  const startIdx = Math.max(0, Math.floor(start * SR));
  const endIdx = Math.min(track.n, Math.floor((start + dur) * SR));
  const total = Math.max(1, endIdx - startIdx);
  let phase = 0;
  let phase2 = 0;
  for (let i = startIdx; i < endIdx; i += 1) {
    const t = (i - startIdx) / SR;
    const local = (i - startIdx) / total;
    let env = 1;
    if (t < attack) env = t / attack;
    if (t > dur - release) env = Math.max(0, (dur - t) / release);
    if (decay > 0) env *= Math.exp(-t * decay);
    const vib = vibrato ? 1 + Math.sin(2 * Math.PI * 5.5 * t) * vibrato : 1;
    phase += (freq * vib) / SR;
    let sample = osc(wave, phase);
    if (detune) {
      phase2 += (freq * vib * (1 + detune)) / SR;
      sample = (sample + osc(wave, phase2)) * 0.5;
    }
    const s = sample * env * gain;
    const lg = Math.cos(((pan + 1) * Math.PI) / 4);
    const rg = Math.sin(((pan + 1) * Math.PI) / 4);
    track.L[i] += s * lg * 1.414;
    track.R[i] += s * rg * 1.414;
  }
}

function addKick(track, start, gain = 0.55) {
  const dur = 0.22;
  const startIdx = Math.floor(start * SR);
  const endIdx = Math.min(track.n, Math.floor((start + dur) * SR));
  let phase = 0;
  for (let i = startIdx; i < endIdx; i += 1) {
    const t = (i - startIdx) / SR;
    const f = 42 + 110 * Math.exp(-t * 32);
    phase += f / SR;
    const s = Math.sin(2 * Math.PI * phase) * Math.exp(-t * 16) * gain;
    track.L[i] += s;
    track.R[i] += s;
  }
}

function addNoise(track, start, dur, gain, decay, highpass = 0) {
  const startIdx = Math.floor(start * SR);
  const endIdx = Math.min(track.n, Math.floor((start + dur) * SR));
  let prev = 0;
  for (let i = startIdx; i < endIdx; i += 1) {
    const t = (i - startIdx) / SR;
    const w = track.rand() * 2 - 1;
    let s = w;
    if (highpass) {
      s = w - prev;
      prev = w;
    }
    const v = s * Math.exp(-t * decay) * gain;
    track.L[i] += v;
    track.R[i] += v * 0.9;
  }
}

function addSnare(track, start, gain = 0.3) {
  addNoise(track, start, 0.18, gain, 24, 1);
  addTone(track, { start, dur: 0.1, freq: 185, wave: 'triangle', gain: gain * 0.5, decay: 28, attack: 0.001 });
}

function addHat(track, start, gain = 0.09, open = false) {
  addNoise(track, start, open ? 0.16 : 0.05, gain, open ? 22 : 70, 1);
}

function addPadChord(track, start, dur, midis, { wave = 'triangle', gain = 0.06, attack = 0.35, release = 0.7 } = {}) {
  midis.forEach((m, i) => {
    addTone(track, {
      start,
      dur,
      freq: midiToFreq(m),
      wave,
      gain,
      pan: (i % 2 === 0 ? -0.35 : 0.35),
      attack,
      release,
      detune: 0.004,
    });
  });
}

function normalizeAndWrite(track, filename) {
  let peak = 0;
  for (let i = 0; i < track.n; i += 1) peak = Math.max(peak, Math.abs(track.L[i]), Math.abs(track.R[i]));
  const norm = peak > 0 ? 0.88 / peak : 1;
  const fadeSamples = Math.floor(0.25 * SR);
  const buffer = Buffer.alloc(44 + track.n * 4);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + track.n * 4, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(SR, 24);
  buffer.writeUInt32LE(SR * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(track.n * 4, 40);
  for (let i = 0; i < track.n; i += 1) {
    let fade = 1;
    if (i > track.n - fadeSamples) fade = Math.max(0, (track.n - i) / fadeSamples);
    const l = Math.max(-1, Math.min(1, track.L[i] * norm * fade));
    const r = Math.max(-1, Math.min(1, track.R[i] * norm * fade));
    buffer.writeInt16LE(Math.round(l * 32767), 44 + i * 4);
    buffer.writeInt16LE(Math.round(r * 32767), 44 + i * 4 + 2);
  }
  fs.writeFileSync(path.join(OUT_DIR, filename), buffer);
  return buffer.length;
}

/* ------------------------------ Clip 1 : Néon Minuit ------------------------------ */
{
  const bpm = 102;
  const beat = 60 / bpm;
  const tr = createTrack(9, 101);
  const bassPat = [45, 45, 48, 45, 50, 50, 48, 43];
  const leadA = [
    [69, 0, 0.5], [72, 0.5, 0.5], [76, 1, 1], [74, 2, 0.5], [72, 2.5, 0.5], [69, 3, 1],
    [67, 4, 0.5], [69, 4.5, 0.5], [72, 5, 1], [71, 6, 0.5], [69, 6.5, 0.5], [67, 7, 1],
  ];
  const leadB = [
    [69, 0, 0.5], [72, 0.5, 0.5], [76, 1, 0.75], [79, 1.75, 0.25], [76, 2, 1], [74, 3, 1],
    [72, 4, 0.5], [74, 4.5, 0.5], [76, 5, 1], [74, 6, 0.5], [72, 6.5, 0.5], [69, 7, 1],
  ];
  for (let b = 0; b < 16; b += 8) {
    (b === 0 ? leadA : leadB).forEach(([m, off, dur]) => {
      addTone(tr, { start: (b + off) * beat, dur: dur * beat * 0.92, freq: midiToFreq(m + 12), wave: 'saw', gain: 0.15, attack: 0.012, release: 0.06, vibrato: 0.004, detune: 0.006, pan: 0.12 });
      addTone(tr, { start: (b + off) * beat, dur: dur * beat * 0.9, freq: midiToFreq(m), wave: 'square', gain: 0.06, attack: 0.01, release: 0.05, pan: -0.2 });
    });
  }
  const totalBeats = Math.ceil(9 / beat);
  for (let b = 0; b < totalBeats; b += 1) {
    const t = b * beat;
    addTone(tr, { start: t, dur: beat * 0.85, freq: midiToFreq(bassPat[b % 8] - 12), wave: 'saw', gain: 0.2, attack: 0.008, release: 0.05, decay: 3.2 });
    addTone(tr, { start: t, dur: beat * 0.8, freq: midiToFreq(bassPat[b % 8]), wave: 'square', gain: 0.055, attack: 0.01, release: 0.05 });
    addKick(tr, t, 0.58);
    if (b % 2 === 1) addSnare(tr, t, 0.22);
    addHat(tr, t + beat * 0.5, 0.06);
    // Arpège
    [57, 60, 64, 69].forEach((m, i) => {
      addTone(tr, { start: t + i * beat * 0.25, dur: beat * 0.22, freq: midiToFreq(m + 12), wave: 'triangle', gain: 0.075, attack: 0.004, release: 0.05, pan: i % 2 ? 0.5 : -0.5 });
    });
  }
  normalizeAndWrite(tr, 'clip-01.wav');
}

/* ------------------------------ Clip 2 : Pixel Sunrise ------------------------------ */
{
  const bpm = 134;
  const beat = 60 / bpm;
  const tr = createTrack(9, 202);
  const bassPat = [48, 55, 48, 52, 48, 55, 57, 55];
  const lead = [
    [72, 0, 0.5], [76, 0.5, 0.5], [79, 1, 0.5], [84, 1.5, 0.5], [79, 2, 0.5], [76, 2.5, 0.5], [72, 3, 0.75],
    [74, 4, 0.5], [77, 4.5, 0.5], [81, 5, 0.5], [84, 5.5, 0.5], [81, 6, 0.5], [79, 6.5, 0.5], [76, 7, 0.75],
  ];
  const totalBeats = Math.ceil(9 / beat);
  for (let b = 0; b < totalBeats; b += 8) {
    lead.forEach(([m, off, dur]) => {
      addTone(tr, { start: (b + off) * beat, dur: dur * beat * 0.88, freq: midiToFreq(m), wave: 'square', gain: 0.12, attack: 0.004, release: 0.03, pan: 0.08 });
      addTone(tr, { start: (b + off) * beat, dur: dur * beat * 0.88, freq: midiToFreq(m + 12), wave: 'triangle', gain: 0.045, attack: 0.004, release: 0.03, pan: -0.25 });
    });
  }
  for (let b = 0; b < totalBeats; b += 1) {
    const t = b * beat;
    addTone(tr, { start: t, dur: beat * 0.5, freq: midiToFreq(bassPat[b % 8]), wave: 'triangle', gain: 0.28, attack: 0.005, release: 0.04 });
    addTone(tr, { start: t + beat * 0.5, dur: beat * 0.45, freq: midiToFreq(bassPat[b % 8]), wave: 'square', gain: 0.07, attack: 0.005, release: 0.04 });
    addKick(tr, t, 0.42);
    if (b % 2 === 1) addSnare(tr, t, 0.2);
    addHat(tr, t + beat * 0.5, 0.07);
    addHat(tr, t + beat * 0.25, 0.035);
    [60, 64, 67, 72, 76, 72, 67, 64].forEach((m, i) => {
      addTone(tr, { start: t + i * beat * 0.125, dur: beat * 0.11, freq: midiToFreq(m + 12), wave: 'square', gain: 0.04, attack: 0.002, release: 0.02, pan: i % 2 ? 0.55 : -0.55 });
    });
  }
  normalizeAndWrite(tr, 'clip-02.wav');
}

/* ------------------------------ Clip 3 : Abysses 2099 ------------------------------ */
{
  const bpm = 86;
  const beat = 60 / bpm;
  const tr = createTrack(9, 303);
  const totalBeats = Math.ceil(9 / beat);
  const chords = [[50, 57, 62, 65], [46, 53, 58, 62], [43, 50, 55, 58], [45, 52, 57, 61]];
  const bellMelody = [
    [74, 0, 1.5], [69, 1.5, 0.5], [72, 2, 1], [70, 3, 1],
    [77, 4, 1.5], [74, 5.5, 0.5], [72, 6, 1], [69, 7, 1],
  ];
  for (let b = 0; b < totalBeats; b += 4) {
    const chord = chords[(b / 4) % chords.length];
    addPadChord(tr, b * beat, beat * 4.2, chord, { wave: 'triangle', gain: 0.075, attack: 0.5, release: 0.8 });
    addPadChord(tr, b * beat, beat * 4.2, chord.map((m) => m + 12), { wave: 'sine', gain: 0.025, attack: 0.7, release: 0.9 });
  }
  for (let b = 0; b < totalBeats; b += 8) {
    bellMelody.forEach(([m, off, dur]) => {
      addTone(tr, { start: (b + off) * beat, dur: dur * beat * 1.1, freq: midiToFreq(m), wave: 'sine', gain: 0.17, attack: 0.01, release: 0.4, decay: 2.4, pan: -0.15 });
      addTone(tr, { start: (b + off) * beat, dur: dur * beat * 0.35, freq: midiToFreq(m + 12), wave: 'sine', gain: 0.05, attack: 0.005, release: 0.15, pan: 0.35 });
    });
  }
  const bassPat = [38, 38, 36, 34, 38, 38, 41, 36];
  for (let b = 0; b < totalBeats; b += 1) {
    const t = b * beat;
    addTone(tr, { start: t, dur: beat * 0.95, freq: midiToFreq(bassPat[b % 8]), wave: 'sine', gain: 0.34, attack: 0.02, release: 0.18, decay: 0.9 });
    addTone(tr, { start: t, dur: beat * 0.6, freq: midiToFreq(bassPat[b % 8] + 12), wave: 'triangle', gain: 0.05, attack: 0.01, release: 0.2 });
    addKick(tr, t, 0.44);
    if (b % 4 === 2) addSnare(tr, t, 0.14);
    addHat(tr, t + beat * 0.5, 0.035);
  }
  normalizeAndWrite(tr, 'clip-03.wav');
}

/* ------------------------------ Clip 4 : Hyperdrive ------------------------------ */
{
  const bpm = 150;
  const beat = 60 / bpm;
  const tr = createTrack(9, 404);
  const totalBeats = Math.ceil(9 / beat);
  const bassPat = [40, 40, 40, 43, 40, 40, 45, 43];
  const riff = [
    [64, 0, 0.25], [64, 0.25, 0.25], [67, 0.5, 0.5], [71, 1, 0.5], [74, 1.5, 0.5], [71, 2, 0.5], [69, 2.5, 0.5], [67, 3, 0.75],
    [64, 4, 0.25], [64, 4.25, 0.25], [67, 4.5, 0.5], [72, 5, 0.5], [76, 5.5, 0.5], [74, 6, 0.5], [71, 6.5, 0.5], [67, 7, 0.75],
  ];
  for (let b = 0; b < totalBeats; b += 8) {
    riff.forEach(([m, off, dur]) => {
      addTone(tr, { start: (b + off) * beat, dur: dur * beat * 0.9, freq: midiToFreq(m), wave: 'saw', gain: 0.15, attack: 0.004, release: 0.03, detune: 0.008, pan: -0.1 });
      addTone(tr, { start: (b + off) * beat, dur: dur * beat * 0.9, freq: midiToFreq(m + 12), wave: 'square', gain: 0.055, attack: 0.003, release: 0.03, pan: 0.25 });
    });
  }
  for (let b = 0; b < totalBeats; b += 1) {
    const t = b * beat;
    for (let i = 0; i < 2; i += 1) {
      addTone(tr, { start: t + i * beat * 0.5, dur: beat * 0.42, freq: midiToFreq(bassPat[b % 8] + i * 12), wave: 'saw', gain: 0.17, attack: 0.004, release: 0.03, decay: 3 });
    }
    addKick(tr, t, 0.56);
    if (b % 2 === 1) addSnare(tr, t, 0.26);
    for (let i = 0; i < 4; i += 1) addHat(tr, t + i * beat * 0.25, i % 2 === 0 ? 0.055 : 0.03);
    if (b % 8 === 7) addNoise(tr, t + beat * 0.5, 0.35, 0.12, 9, 0);
  }
  normalizeAndWrite(tr, 'clip-04.wav');
}

/* ------------------------------ Clip 5 : Café Cosmos ------------------------------ */
{
  const bpm = 82;
  const beat = 60 / bpm;
  const tr = createTrack(9, 505);
  const totalBeats = Math.ceil(9 / beat);
  const chords = [[41, 48, 57, 64, 67], [40, 47, 55, 62, 67], [38, 45, 53, 60, 64], [43, 50, 57, 62, 65]];
  const melody = [
    [72, 0, 1], [69, 1, 0.5], [67, 1.5, 0.5], [64, 2, 1.5], [67, 3.5, 0.5],
    [69, 4, 1], [72, 5, 0.5], [74, 5.5, 0.5], [72, 6, 1.5], [69, 7.5, 0.5],
  ];
  for (let b = 0; b < totalBeats; b += 4) {
    const chord = chords[(b / 4) % chords.length];
    addPadChord(tr, b * beat, beat * 4.1, chord, { wave: 'sine', gain: 0.1, attack: 0.25, release: 0.6 });
    addPadChord(tr, b * beat, beat * 4.1, chord.map((m) => m + 12), { wave: 'triangle', gain: 0.025, attack: 0.4, release: 0.7 });
    addTone(tr, { start: b * beat, dur: beat * 3.5, freq: midiToFreq(chord[0]), wave: 'triangle', gain: 0.2, attack: 0.03, release: 0.3, decay: 0.6 });
  }
  for (let b = 0; b < totalBeats; b += 8) {
    melody.forEach(([m, off, dur]) => {
      addTone(tr, { start: (b + off) * beat, dur: dur * beat * 0.95, freq: midiToFreq(m), wave: 'sine', gain: 0.18, attack: 0.02, release: 0.2, vibrato: 0.005, pan: 0.15 });
      addTone(tr, { start: (b + off) * beat + 0.12, dur: dur * beat * 0.6, freq: midiToFreq(m + 12), wave: 'triangle', gain: 0.035, attack: 0.01, release: 0.15, pan: -0.35 });
    });
  }
  for (let b = 0; b < totalBeats; b += 1) {
    const t = b * beat;
    addKick(tr, t, 0.4);
    if (b % 2 === 1) addSnare(tr, t + beat * 0.02, 0.11);
    addHat(tr, t + beat * 0.5, 0.035);
    addHat(tr, t + beat * 0.75, 0.022);
  }
  normalizeAndWrite(tr, 'clip-05.wav');
}

const files = fs.readdirSync(OUT_DIR).filter((f) => f.endsWith('.wav'));
console.log(`Extraits générés dans ${OUT_DIR} :`);
for (const f of files) console.log(` - ${f} (${(fs.statSync(path.join(OUT_DIR, f)).size / 1024).toFixed(0)} Ko)`);
