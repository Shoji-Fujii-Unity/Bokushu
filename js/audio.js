'use strict';
// Bokushu (墨守) - Procedural Dark-Tactical Stereo Audio Engine (DSP Synth -> WAV -> Howler.js)
const AudioSys = (() => {
  const SR_SFX = 44100;
  const SR_BGM = 22050;
  const TWO_PI = Math.PI * 2;

  // Fast 2048-point sine lookup table (eliminates Math.sin bottleneck in audio loops)
  const LUT_SIZE = 2048;
  const LUT_MASK = LUT_SIZE - 1;
  const SIN_LUT = new Float32Array(LUT_SIZE);
  for (let i = 0; i < LUT_SIZE; i++) SIN_LUT[i] = Math.sin((i / LUT_SIZE) * TWO_PI);
  function fastSin(cycles) {
    return SIN_LUT[((cycles * LUT_SIZE) | 0) & LUT_MASK];
  }

  let enabled = true;
  let ready = false;
  let initFailed = false;
  const howls = {};
  const bgmCache = {};
  let bgmHowl = null;
  let bgmTheme = null;       // null | 'menu' | 0 | 1 | 2
  let bgmPlayingKey = null;
  let bgmPausedForHidden = false;
  const lastPlayed = {};

  // Deterministic PRNG for clean, repeatable DSP synthesis
  let rngSeed = 0x5f3759df;
  function rand() {
    rngSeed = (Math.imul(rngSeed, 1664525) + 1013904223) >>> 0;
    return (rngSeed / 4294967296) * 2 - 1;
  }

  // ---------- Utility & Math ----------
  function midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }

  function softClip(buf, drive) {
    const d = drive || 1.0;
    for (let i = 0; i < buf.length; i++) {
      const v = buf[i] * d;
      // Fast smooth rational tanh approximation for |v|<3, exact Math.tanh fallback
      if (!Number.isFinite(v)) { buf[i] = 0; continue; }
      if (v > 3) buf[i] = 0.995;
      else if (v < -3) buf[i] = -0.995;
      else {
        const v2 = v * v;
        buf[i] = v * (27 + v2) / (27 + 9 * v2);
      }
    }
    return buf;
  }

  // Standard biquad filter with optional loop wrap warm-up for zero-click seamless loops
  function biquad(samples, sr, type, freq, Q, wrapLoop) {
    const n = samples.length;
    const out = new Float32Array(n);
    const f0 = Math.max(20, Math.min(sr * 0.45, freq));
    const q = Q || 0.707;
    const w0 = TWO_PI * f0 / sr;
    const cosw = Math.cos(w0);
    const sinw = Math.sin(w0);
    const alpha = sinw / (2 * q);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'lowpass') {
      b0 = (1 - cosw) / 2; b1 = 1 - cosw; b2 = (1 - cosw) / 2;
      a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
    } else if (type === 'highpass') {
      b0 = (1 + cosw) / 2; b1 = -(1 + cosw); b2 = (1 + cosw) / 2;
      a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
    } else {
      b0 = alpha; b1 = 0; b2 = -alpha;
      a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
    }
    b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;

    if (wrapLoop && n > 0) {
      const warm = Math.min(n, 256);
      for (let i = n - warm; i < n; i++) {
        const x0 = samples[i];
        const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x0; y2 = y1; y1 = y0;
      }
    }

    for (let i = 0; i < n; i++) {
      const x0 = samples[i];
      const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      out[i] = y0;
      x2 = x1; x1 = x0; y2 = y1; y1 = y0;
    }
    return out;
  }

  // ---------- WAV Encoding (Blob URL primary, Base64 fallback) ----------
  function encodeWavUrl(left, right, sr) {
    const ch = right ? 2 : 1;
    const n = left.length;
    const bytesPerSample = 2;
    const blockAlign = ch * bytesPerSample;
    const dataSize = n * blockAlign;
    const bytes = new Uint8Array(44 + dataSize);
    const dv = new DataView(bytes.buffer);

    dv.setUint32(0, 0x52494646, false);      // "RIFF"
    dv.setUint32(4, 36 + dataSize, true);
    dv.setUint32(8, 0x57415645, false);      // "WAVE"
    dv.setUint32(12, 0x666D7420, false);     // "fmt "
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);               // PCM
    dv.setUint16(22, ch, true);
    dv.setUint32(24, sr, true);
    dv.setUint32(28, sr * blockAlign, true);
    dv.setUint16(32, blockAlign, true);
    dv.setUint16(34, 16, true);
    dv.setUint32(36, 0x64617461, false);     // "data"
    dv.setUint32(40, dataSize, true);

    let off = 44;
    if (ch === 1) {
      for (let i = 0; i < n; i++) {
        let s = left[i];
        if (s > 1) s = 1; else if (s < -1) s = -1;
        dv.setInt16(off, (s * 32767) | 0, true);
        off += 2;
      }
    } else {
      for (let i = 0; i < n; i++) {
        let l = left[i], r = right[i];
        if (l > 1) l = 1; else if (l < -1) l = -1;
        if (r > 1) r = 1; else if (r < -1) r = -1;
        dv.setInt16(off, (l * 32767) | 0, true);
        dv.setInt16(off + 2, (r * 32767) | 0, true);
        off += 4;
      }
    }

    if (typeof URL !== 'undefined' && typeof Blob !== 'undefined' && URL.createObjectURL) {
      return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    }
    let b64 = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      b64 += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return 'data:audio/wav;base64,' + btoa(b64);
  }

  // ---------- Mixing Helpers ----------
  function addMono(dest, startSec, src, sr, gain) {
    const off = Math.floor(startSec * sr);
    const g = gain != null ? gain : 1;
    const len = src.length;
    const dlen = dest.length;
    for (let i = 0; i < len; i++) {
      const j = off + i;
      if (j >= 0 && j < dlen) dest[j] += src[i] * g;
    }
  }

  function addLoopStereo(L, R, startSec, src, sr, pan, gain) {
    const n = L.length;
    const off = ((Math.floor(startSec * sr) % n) + n) % n;
    const p = Math.max(-1, Math.min(1, pan || 0));
    const g = gain != null ? gain : 1;
    const gl = Math.cos((p + 1) * Math.PI * 0.25) * g;
    const gr = Math.sin((p + 1) * Math.PI * 0.25) * g;
    const len = src.length;
    let j = off;
    for (let i = 0; i < len; i++) {
      const v = src[i];
      L[j] += v * gl;
      R[j] += v * gr;
      if (++j === n) j = 0;
    }
  }

  // Dark concert hall / stone fortress ambience (wrapped seamlessly across loop boundary)
  function applyLoopAmbience(L, R, sr, wet) {
    const n = L.length;
    const dL0 = Math.floor(0.089 * sr), dL1 = Math.floor(0.197 * sr), dL2 = Math.floor(0.353 * sr), dL3 = Math.floor(0.541 * sr);
    const dR0 = Math.floor(0.113 * sr), dR1 = Math.floor(0.239 * sr), dR2 = Math.floor(0.409 * sr), dR3 = Math.floor(0.613 * sr);
    const revL = new Float32Array(n);
    const revR = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const iL0 = i >= dL0 ? i - dL0 : i - dL0 + n;
      const iL1 = i >= dL1 ? i - dL1 : i - dL1 + n;
      const iL2 = i >= dL2 ? i - dL2 : i - dL2 + n;
      const iL3 = i >= dL3 ? i - dL3 : i - dL3 + n;
      revL[i] = R[iL0] * 0.24 + R[iL1] * 0.16 + R[iL2] * 0.10 + R[iL3] * 0.06;

      const iR0 = i >= dR0 ? i - dR0 : i - dR0 + n;
      const iR1 = i >= dR1 ? i - dR1 : i - dR1 + n;
      const iR2 = i >= dR2 ? i - dR2 : i - dR2 + n;
      const iR3 = i >= dR3 ? i - dR3 : i - dR3 + n;
      revR[i] = L[iR0] * 0.24 + L[iR1] * 0.16 + L[iR2] * 0.10 + L[iR3] * 0.06;
    }
    const fL = biquad(revL, sr, 'lowpass', 2100, 0.55, true);
    const fR = biquad(revR, sr, 'lowpass', 2100, 0.55, true);
    for (let i = 0; i < n; i++) {
      L[i] += fL[i] * wet;
      R[i] += fR[i] * wet;
    }
  }

  // ---------- Core Oscillators & Envelopes ----------
  function envAD(t, dur, attack, decayPower) {
    const a = attack > 0 ? Math.min(1, t / attack) : 1;
    const rel = Math.max(0, 1 - t / dur);
    const fadeOut = dur - t < 0.008 ? Math.max(0, (dur - t) / 0.008) : 1;
    return a * Math.pow(rel, decayPower || 1.6) * fadeOut;
  }

  function osc(dur, sr, freqFn, waveFn, envFn) {
    const n = Math.max(1, Math.ceil(dur * sr));
    const out = new Float32Array(n);
    const invSr = 1 / sr;
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i * invSr;
      ph += freqFn(t) * invSr;
      out[i] = waveFn(ph, t) * envFn(t);
    }
    return out;
  }

  function noiseBuf(dur, sr, envFn) {
    const n = Math.max(1, Math.ceil(dur * sr));
    const out = new Float32Array(n);
    const invSr = 1 / sr;
    for (let i = 0; i < n; i++) {
      out[i] = rand() * envFn(i * invSr);
    }
    return out;
  }

  // ---------- Fast, Serious Orchestral & Eastern Tactical Instruments ----------

  // Karplus-Strong physical-modeling plucked string (Biwa / Koto / Shamisen)
  function synthKoto(sr, freq, dur, vol, damp) {
    const n = Math.max(1, Math.ceil(dur * sr));
    const out = new Float32Array(n);
    const period = Math.max(4, Math.round(sr / Math.max(40, freq)));
    const ring = new Float32Array(period);
    let lp = 0;
    for (let i = 0; i < period; i++) {
      const pick = Math.sin((i / period) * Math.PI) * 0.48 + rand() * 0.52;
      lp = lp * 0.42 + pick * 0.58;
      ring[i] = lp;
    }
    const decay = (damp != null ? damp : 0.994) * 0.5;
    const attSamples = Math.max(1, Math.floor(0.004 * sr));
    const tailSamples = Math.max(1, Math.floor(0.03 * sr));
    const tailStart = n - tailSamples;
    let idx = 0;
    for (let i = 0; i < n; i++) {
      const next = idx + 1 === period ? 0 : idx + 1;
      const val = ring[idx];
      ring[idx] = (val + ring[next]) * decay;
      idx = next;
      let env = vol;
      if (i < attSamples) env *= i / attSamples;
      if (i > tailStart) env *= (n - i) / tailSamples;
      out[i] = val * env;
    }
    return out;
  }

  // Deep solemn iron bell / temple gong chime
  function synthIronBell(sr, freq, dur, vol) {
    const n = Math.max(1, Math.ceil(dur * sr));
    const out = new Float32Array(n);
    const invSr = 1 / sr;
    const df1 = freq * invSr, df2 = freq * 2.0 * invSr, df3 = freq * 2.76 * invSr, df4 = freq * 4.07 * invSr;
    const d1 = Math.exp(-2.2 * invSr), d2 = Math.exp(-4.0 * invSr), d3 = Math.exp(-6.2 * invSr), d4 = Math.exp(-9.5 * invSr);
    let e1 = 1.0, e2 = 0.42, e3 = 0.24, e4 = 0.12;
    let p1 = 0, p2 = 0, p3 = 0, p4 = 0;
    const attN = Math.max(1, Math.floor(0.005 * sr));
    const tailN = Math.max(1, Math.floor(0.02 * sr));
    const tailStart = n - tailN;
    const scale = vol * 0.55;
    for (let i = 0; i < n; i++) {
      const s = fastSin(p1) * e1 + fastSin(p2) * e2 + fastSin(p3) * e3 + fastSin(p4) * e4;
      p1 += df1; p2 += df2; p3 += df3; p4 += df4;
      e1 *= d1; e2 *= d2; e3 *= d3; e4 *= d4;
      let env = scale;
      if (i < attN) env *= i / attN;
      if (i > tailStart) env *= (n - i) / tailN;
      out[i] = s * env;
    }
    return out;
  }

  // Bowed dark cello / low string ensemble chord (LUT + control-rate vibrato + fast 1-pole LP)
  function synthStrings(sr, freqs, dur, vol, cutHz) {
    const n = Math.max(1, Math.ceil(dur * sr));
    const out = new Float32Array(n);
    const invSr = 1 / sr;
    const perVoice = vol / Math.max(1, freqs.length);
    const attN = Math.max(1, Math.floor(Math.min(0.55, dur * 0.32) * sr));
    const relN = Math.max(1, Math.floor(Math.min(0.60, dur * 0.35) * sr));
    const relStart = n - relN;

    for (let v = 0; v < freqs.length; v++) {
      const f = freqs[v];
      const base1 = f * 0.996 * invSr;
      const base2 = f * 1.004 * invSr;
      let p1 = v * 0.27, p2 = v * 0.61;
      let dp1 = base1, dp2 = base2;
      for (let i = 0; i < n; i++) {
        if ((i & 31) === 0) {
          const vib = 1 + 0.003 * fastSin(4.8 * i * invSr + v * 0.17);
          dp1 = base1 * vib;
          dp2 = base2 * vib;
        }
        p1 += dp1; if (p1 >= 1) p1 -= 1;
        p2 += dp2; if (p2 >= 1) p2 -= 1;
        const s = (p1 * 2 - 1) * 0.30 + (p2 * 2 - 1) * 0.30 + fastSin(p1) * 0.42;
        let env = perVoice;
        if (i < attN) env *= i / attN;
        if (i > relStart) env *= (n - i) / relN;
        out[i] += s * env;
      }
    }
    // Warm 2-stage 1-pole lowpass (smooth -12dB/oct cello body, blazingly fast)
    const a = Math.min(0.92, TWO_PI * (cutHz || 880) * invSr);
    let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) {
      y1 += a * (out[i] - y1);
      y2 += a * (y1 - y2);
      out[i] = y2;
    }
    return out;
  }

  // Dark expressive cinema horn / low brass with dynamic filter bloom (zero per-sample exp/sin!)
  function synthDarkBrass(sr, freq, dur, vol, maxCutHz) {
    const n = Math.max(1, Math.ceil(dur * sr));
    const out = new Float32Array(n);
    const invSr = 1 / sr;
    const topCut = maxCutHz || 1350;
    const base1 = freq * 0.997 * invSr;
    const base2 = freq * 1.003 * invSr;
    const baseSub = freq * 0.5 * invSr;
    const attN = Math.max(1, Math.floor(0.07 * sr));
    const relN = Math.max(1, Math.floor(0.14 * sr));
    const relStart = n - relN;
    const bloomAttN = Math.max(1, Math.floor(0.18 * sr));
    const bloomDec = Math.exp(-0.55 * invSr);
    let bloomE = 1.0;
    let p1 = 0, p2 = 0, pSub = 0;
    let dp1 = base1, dp2 = base2;
    let lp = 0, lpA = Math.min(0.85, TWO_PI * (topCut * 0.35) * invSr);

    for (let i = 0; i < n; i++) {
      if ((i & 31) === 0) {
        const vibAmp = i < bloomAttN ? (i / bloomAttN) * 0.0032 : 0.0032;
        const vib = 1 + vibAmp * fastSin(5.0 * i * invSr);
        dp1 = base1 * vib;
        dp2 = base2 * vib;
        const rise = i < bloomAttN ? i / bloomAttN : 1;
        const fc = Math.max(160, Math.min(sr * 0.40, topCut * (0.32 + 0.68 * rise * bloomE)));
        lpA = Math.min(0.88, TWO_PI * fc * invSr);
      }
      bloomE *= bloomDec;
      p1 += dp1; if (p1 >= 1) p1 -= 1;
      p2 += dp2; if (p2 >= 1) p2 -= 1;
      pSub += baseSub; if (pSub >= 1) pSub -= 1;
      const raw = (p1 * 2 - 1) * 0.44 + (p2 * 2 - 1) * 0.44 + fastSin(pSub) * 0.30;
      lp += lpA * (raw - lp);
      let env = vol;
      if (i < attN) env *= i / attN;
      if (i > relStart) env *= (n - i) / relN;
      out[i] = lp * env;
    }
    return out;
  }

  // Haunting dark shakuhachi / solo bamboo war-flute
  function synthWind(sr, freq, dur, vol) {
    const n = Math.max(1, Math.ceil(dur * sr));
    const out = new Float32Array(n);
    const invSr = 1 / sr;
    const baseDf = freq * invSr;
    const attN = Math.max(1, Math.floor(0.09 * sr));
    const relN = Math.max(1, Math.floor(0.16 * sr));
    const relStart = n - relN;
    const vibAttN = Math.max(1, Math.floor(0.25 * sr));
    const scoopDec = Math.exp(-14 * invSr);
    const breathDec = Math.exp(-5.0 * invSr);
    const lpA = Math.min(0.90, TWO_PI * 2400 * invSr);
    let scoopE = 1.0, breathE = 1.0;
    let ph = 0, df = baseDf, breathLp = 0, outLp = 0;

    for (let i = 0; i < n; i++) {
      if ((i & 15) === 0) {
        const vibAmp = i < vibAttN ? (i / vibAttN) * 0.0055 : 0.0055;
        const vib = 1 + vibAmp * fastSin(5.2 * i * invSr);
        df = baseDf * (1 - 0.022 * scoopE) * vib;
      }
      scoopE *= scoopDec;
      breathE *= breathDec;
      ph += df;
      const body = fastSin(ph) * 0.72 + fastSin(ph * 2) * 0.18 + fastSin(ph * 3) * 0.06;
      const air = rand();
      breathLp = breathLp * 0.68 + air * 0.32;
      const raw = body + (air - breathLp) * (0.25 * breathE + 0.10);
      outLp += lpA * (raw - outLp);
      let env = vol;
      if (i < attN) env *= i / attN;
      if (i > relStart) env *= (n - i) / relN;
      out[i] = outLp * env;
    }
    return out;
  }

  // Deep resonant contrabass / sub pulse
  function synthSubBass(sr, freq, dur, vol, brightHz) {
    const n = Math.max(1, Math.ceil(dur * sr));
    const out = new Float32Array(n);
    const invSr = 1 / sr;
    const df = freq * invSr;
    const attN = Math.max(1, Math.floor(0.012 * sr));
    const relN = Math.max(1, Math.floor(0.05 * sr));
    const relStart = n - relN;
    const dec = Math.exp(-2.4 * invSr);
    const a = Math.min(0.85, TWO_PI * (brightHz || 400) * invSr);
    let p = 0, e = 1.0, y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) {
      p += df; if (p >= 1) p -= 1;
      const raw = (fastSin(p) * 0.72 + (p * 2 - 1) * 0.34) * (0.55 * e + 0.45);
      e *= dec;
      y1 += a * (raw - y1);
      y2 += a * (y1 - y2);
      let env = vol;
      if (i < attN) env *= i / attN;
      if (i > relStart) env *= (n - i) / relN;
      out[i] = y2 * env;
    }
    return out;
  }

  // Deep War Taiko drum (pitch-dropping skin + wooden bachi strike)
  function synthTaiko(sr, baseHz, dur, vol) {
    const n = Math.ceil(dur * sr);
    const out = new Float32Array(n);
    const invSr = 1 / sr;
    const rawStick = noiseBuf(0.035, sr, t => Math.exp(-70 * t));
    const stick = biquad(rawStick, sr, 'bandpass', 1400, 1.1);
    const pitchDec = Math.exp(-26 * invSr);
    const skinDec = Math.exp(-5.8 * invSr);
    const ovDec = Math.exp(-14 * invSr);
    const fadeN = Math.max(1, Math.floor(0.025 * sr));
    const fadeStart = n - fadeN;
    const lpA = Math.min(0.88, TWO_PI * 950 * invSr);
    let pE = 1.0, sE = 1.0, oE = 1.0;
    let ph = 0, ph2 = 0, lp = 0;
    for (let i = 0; i < n; i++) {
      const f = baseHz * (1 + 1.45 * pE);
      pE *= pitchDec;
      ph += f * invSr;
      ph2 += f * 1.58 * invSr;
      const skin = fastSin(ph) * sE + fastSin(ph2) * 0.22 * oE;
      sE *= skinDec; oE *= ovDec;
      const hit = i < stick.length ? stick[i] * 0.42 : 0;
      const fade = i > fadeStart ? (n - i) / fadeN : 1;
      lp += lpA * ((skin + hit) * fade * vol - lp);
      out[i] = lp;
    }
    return out;
  }

  // Taiko wooden rim click ("ka")
  function synthRim(sr, vol) {
    const dur = 0.075;
    const raw = noiseBuf(dur, sr, t => Math.min(1, t / 0.001) * Math.exp(-42 * t));
    const clack = biquad(raw, sr, 'bandpass', 2400, 2.4);
    const wood = osc(dur, sr, t => 920 - 180 * Math.min(1, t / 0.03),
      ph => fastSin(ph),
      t => Math.exp(-48 * t) * 0.55);
    const out = new Float32Array(clack.length);
    for (let i = 0; i < out.length; i++) out[i] = (clack[i] * 0.9 + wood[i] * 0.6) * vol;
    return out;
  }

  // Tight military field snare
  function synthSnare(sr, vol) {
    const dur = 0.21;
    const n = Math.ceil(dur * sr);
    const rawNoise = noiseBuf(dur, sr, t => Math.min(1, t / 0.0015) * Math.exp(-17 * t));
    const wire = biquad(rawNoise, sr, 'bandpass', 2500, 0.85);
    const shell = osc(dur, sr, t => 175 - 65 * Math.min(1, t / 0.055),
      ph => fastSin(ph),
      t => Math.min(1, t / 0.002) * Math.exp(-21 * t));
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = (wire[i] * 0.82 + shell[i] * 0.62) * vol;
    return out;
  }

  // Muted dark metallic tick / steel hi-hat
  function synthHat(sr, dur, vol) {
    const raw = noiseBuf(dur, sr, t => Math.min(1, t / 0.0015) * Math.exp(-(t / dur) * 6.5));
    const filtered = biquad(raw, sr, 'bandpass', 6200, 1.2);
    for (let i = 0; i < filtered.length; i++) filtered[i] *= vol;
    return filtered;
  }

  // ---------- Serious Tactical SFX Synthesis ----------
  function buildSfx() {
    const S = {};
    const sr = SR_SFX;

    // 1. UI Click: crisp damped gunmetal switch toggle
    {
      const buf = new Float32Array(Math.ceil(0.055 * sr));
      const snap = biquad(noiseBuf(0.018, sr, t => envAD(t, 0.018, 0.001, 2.8) * 0.42), sr, 'bandpass', 2900, 1.5);
      const body = osc(0.035, sr, t => 540 * Math.exp(-28 * t) + 180,
        ph => fastSin(ph),
        t => envAD(t, 0.035, 0.001, 2.4) * 0.28);
      addMono(buf, 0, snap, sr);
      addMono(buf, 0, body, sr);
      S.click = softClip(buf);
    }

    // 2. UI Error: dull mechanical lockout double-thud
    {
      const buf = new Float32Array(Math.ceil(0.20 * sr));
      const t1 = biquad(osc(0.075, sr, () => 135, ph => ((ph % 1) * 2 - 1),
        t => envAD(t, 0.075, 0.004, 1.9) * 0.36), sr, 'lowpass', 420, 0.85);
      const t2 = biquad(osc(0.095, sr, () => 102, ph => ((ph % 1) * 2 - 1),
        t => envAD(t, 0.095, 0.004, 1.9) * 0.36), sr, 'lowpass', 360, 0.85);
      addMono(buf, 0, t1, sr);
      addMono(buf, 0.085, t2, sr);
      S.error = softClip(buf);
    }

    // 3. Bolt Turret: sharp repeating-ballista / autocannon mechanical snap
    {
      const buf = new Float32Array(Math.ceil(0.105 * sr));
      const punch = osc(0.075, sr, t => 520 * Math.exp(-24 * t) + 135,
        ph => fastSin(ph) * 0.75 + (((ph % 1) * 2 - 1) * 0.25),
        t => envAD(t, 0.075, 0.0015, 2.3) * 0.34);
      const mech = biquad(noiseBuf(0.032, sr, t => envAD(t, 0.032, 0.001, 2.6) * 0.36), sr, 'bandpass', 2400, 1.1);
      addMono(buf, 0, punch, sr);
      addMono(buf, 0, mech, sr);
      S.shoot = softClip(buf);
    }

    // 4. Howitzer Cannon: heavy cast-iron breech thump + gritty blast
    {
      const buf = new Float32Array(Math.ceil(0.28 * sr));
      const thump = osc(0.20, sr, t => 165 * Math.exp(-16 * t) + 42,
        ph => fastSin(ph),
        t => envAD(t, 0.20, 0.0025, 1.8) * 0.72);
      const blast = biquad(noiseBuf(0.20, sr, t => envAD(t, 0.20, 0.002, 2.1) * 0.62), sr, 'lowpass', 920, 0.85);
      const crack = biquad(noiseBuf(0.04, sr, t => envAD(t, 0.04, 0.001, 2.5) * 0.42), sr, 'bandpass', 2100, 1.0);
      addMono(buf, 0, thump, sr);
      addMono(buf, 0, blast, sr);
      addMono(buf, 0, crack, sr);
      S.cannon = softClip(buf, 1.2);
    }

    // 5. Heavy Mortar: hollow deep steel tube "THOOMP"
    {
      const buf = new Float32Array(Math.ceil(0.32 * sr));
      const tube = osc(0.26, sr, t => 220 * Math.exp(-13 * t) + 56,
        ph => fastSin(ph) * 0.85 + fastSin(ph * 2) * 0.15,
        t => envAD(t, 0.26, 0.004, 1.9) * 0.72);
      const air = biquad(noiseBuf(0.18, sr, t => envAD(t, 0.18, 0.005, 2.2) * 0.48), sr, 'bandpass', 480, 1.6);
      const clang = synthIronBell(sr, 310, 0.16, 0.18);
      addMono(buf, 0, tube, sr);
      addMono(buf, 0, air, sr);
      addMono(buf, 0, clang, sr);
      S.mortar = softClip(buf, 1.15);
    }

    // 6. Explosion (boom): seismic sub-shockwave + low rubble roar + debris
    {
      const buf = new Float32Array(Math.ceil(0.50 * sr));
      const sub = osc(0.42, sr, t => 112 * Math.exp(-8.5 * t) + 30,
        ph => fastSin(ph),
        t => envAD(t, 0.42, 0.003, 1.55) * 0.74);
      const roar = biquad(noiseBuf(0.46, sr, t => envAD(t, 0.46, 0.004, 1.85) * 0.72), sr, 'lowpass', 620, 0.8);
      const grit = biquad(noiseBuf(0.22, sr, t => envAD(t, 0.22, 0.002, 2.1) * 0.36), sr, 'bandpass', 1550, 0.9);
      addMono(buf, 0, sub, sr);
      addMono(buf, 0, roar, sr);
      addMono(buf, 0.008, grit, sr);
      S.boom = softClip(buf, 1.25);
    }

    // 7. Arc Coil / Prism zap: harsh industrial high-voltage electrical discharge
    {
      const buf = new Float32Array(Math.ceil(0.18 * sr));
      const arc = osc(0.15, sr,
        t => 1450 * Math.exp(-11 * t) + 260 + 380 * fastSin(t * 43),
        ph => ((ph % 1) * 2 - 1) * 0.65 + fastSin(ph) * 0.35,
        t => envAD(t, 0.15, 0.002, 2.0) * 0.34);
      const fArc = biquad(arc, sr, 'bandpass', 1650, 0.8);
      const crackle = biquad(noiseBuf(0.12, sr, t => envAD(t, 0.12, 0.001, 2.3) * 0.40), sr, 'highpass', 3000, 0.8);
      const hum = osc(0.10, sr, () => 120, ph => fastSin(ph),
        t => envAD(t, 0.10, 0.002, 1.8) * 0.26);
      addMono(buf, 0, fArc, sr);
      addMono(buf, 0, crackle, sr);
      addMono(buf, 0, hum, sr);
      S.zap = softClip(buf, 1.15);
    }

    // 8. Railgun: heavy electromagnetic discharge + supersonic whip + sub punch
    {
      const buf = new Float32Array(Math.ceil(0.36 * sr));
      const whip = osc(0.18, sr, t => 2400 * Math.exp(-20 * t) + 150,
        ph => fastSin(ph) * 0.6 + (((ph % 1) * 2 - 1) * 0.4),
        t => envAD(t, 0.18, 0.002, 1.85) * 0.52);
      const punch = osc(0.18, sr, t => 125 * Math.exp(-14 * t) + 40,
        ph => fastSin(ph),
        t => envAD(t, 0.18, 0.002, 1.65) * 0.60);
      const crack = biquad(noiseBuf(0.12, sr, t => envAD(t, 0.12, 0.001, 2.4) * 0.58), sr, 'bandpass', 2400, 0.75);
      const railRing = synthIronBell(sr, 780, 0.28, 0.24);
      addMono(buf, 0, whip, sr);
      addMono(buf, 0, punch, sr);
      addMono(buf, 0, crack, sr);
      addMono(buf, 0.015, railRing, sr);
      S.rail = softClip(buf, 1.2);
    }

    // 9. AP Sniper: sharp high-caliber anti-materiel rifle crack + dark canyon echo
    {
      const buf = new Float32Array(Math.ceil(0.42 * sr));
      const crack = biquad(noiseBuf(0.06, sr, t => envAD(t, 0.06, 0.0008, 3.0) * 0.85), sr, 'bandpass', 2800, 0.65);
      const kick = osc(0.14, sr, t => 190 * Math.exp(-24 * t) + 52,
        ph => fastSin(ph),
        t => envAD(t, 0.14, 0.0015, 2.0) * 0.68);
      const tail = biquad(noiseBuf(0.34, sr, t => envAD(t, 0.34, 0.01, 2.3) * 0.42), sr, 'lowpass', 1100, 0.7);
      const bolt = synthIronBell(sr, 1180, 0.14, 0.14);
      addMono(buf, 0, crack, sr);
      addMono(buf, 0, kick, sr);
      addMono(buf, 0.02, tail, sr);
      addMono(buf, 0.11, bolt, sr);
      S.sniper = softClip(buf, 1.25);
    }

    // 10. Frost / Cryo: cold brittle ice crystallization whisper
    {
      const buf = new Float32Array(Math.ceil(0.28 * sr));
      const chill = biquad(noiseBuf(0.24, sr, t => envAD(t, 0.24, 0.02, 1.9) * 0.26), sr, 'bandpass', 3600, 2.5);
      const creak = synthIronBell(sr, 1340, 0.18, 0.16);
      addMono(buf, 0, chill, sr);
      addMono(buf, 0.02, creak, sr);
      S.frost = softClip(buf);
    }

    // 11. Blight Vent (Poison): ominous toxic steam hiss & dark bubbling
    {
      const buf = new Float32Array(Math.ceil(0.22 * sr));
      const hiss = biquad(noiseBuf(0.20, sr, t => envAD(t, 0.20, 0.02, 1.8) * 0.26), sr, 'bandpass', 1350, 2.0);
      const vent = osc(0.10, sr, t => 220 + 180 * (t / 0.10),
        ph => fastSin(ph),
        t => envAD(t, 0.10, 0.01, 1.8) * 0.16);
      addMono(buf, 0, hiss, sr);
      addMono(buf, 0.03, vent, sr);
      S.poison = softClip(buf);
    }

    // 12. Hit impact: armored thud + faint metallic tick
    {
      const buf = new Float32Array(Math.ceil(0.06 * sr));
      const thud = osc(0.05, sr, t => 220 * Math.exp(-34 * t) + 75,
        ph => fastSin(ph),
        t => envAD(t, 0.05, 0.0015, 2.1) * 0.30);
      const steel = biquad(noiseBuf(0.022, sr, t => envAD(t, 0.022, 0.001, 2.5) * 0.24), sr, 'bandpass', 2400, 1.4);
      addMono(buf, 0, thud, sr);
      addMono(buf, 0, steel, sr);
      S.hit = softClip(buf);
    }

    // 13. Enemy Eliminated: grounded armor shatter / dark dissolution thud
    {
      const buf = new Float32Array(Math.ceil(0.18 * sr));
      const drop = osc(0.13, sr, t => 260 * Math.exp(-15 * t) + 58,
        ph => fastSin(ph),
        t => envAD(t, 0.13, 0.002, 1.9) * 0.42);
      const crunch = biquad(noiseBuf(0.10, sr, t => envAD(t, 0.10, 0.002, 2.4) * 0.32), sr, 'bandpass', 1400, 1.0);
      const shard = synthIronBell(sr, 590, 0.12, 0.14);
      addMono(buf, 0, drop, sr);
      addMono(buf, 0, crunch, sr);
      addMono(buf, 0.01, shard, sr);
      S.pop = softClip(buf, 1.1);
    }

    // 14. Fortification Place: heavy stone/iron lock-in + resonant clamp
    {
      const buf = new Float32Array(Math.ceil(0.28 * sr));
      const slam = synthTaiko(sr, 72, 0.18, 0.62);
      const clamp = biquad(noiseBuf(0.05, sr, t => envAD(t, 0.05, 0.002, 2.4) * 0.35), sr, 'bandpass', 1200, 1.2);
      const lock = synthIronBell(sr, midi(57), 0.22, 0.24);
      addMono(buf, 0, slam, sr);
      addMono(buf, 0.015, clamp, sr);
      addMono(buf, 0.04, lock, sr);
      S.place = softClip(buf, 1.1);
    }

    // 15. Fortification Upgrade: forged-steel resonance + solemn fifth swell
    {
      const buf = new Float32Array(Math.ceil(0.56 * sr));
      addMono(buf, 0.00, synthTaiko(sr, 85, 0.18, 0.38), sr);
      addMono(buf, 0.02, synthIronBell(sr, midi(57), 0.36, 0.30), sr);
      addMono(buf, 0.09, synthIronBell(sr, midi(64), 0.38, 0.30), sr);
      addMono(buf, 0.16, synthIronBell(sr, midi(69), 0.38, 0.34), sr);
      addMono(buf, 0.08, synthDarkBrass(sr, midi(57), 0.38, 0.22, 1100), sr);
      S.upgrade = softClip(buf);
    }

    // 16. Dismantle / Sell: metallic salvage clink + slide
    {
      const buf = new Float32Array(Math.ceil(0.28 * sr));
      const slide = biquad(noiseBuf(0.14, sr, t => envAD(t, 0.14, 0.005, 2.0) * 0.28), sr, 'bandpass', 1800, 1.4);
      addMono(buf, 0.00, slide, sr);
      addMono(buf, 0.02, synthIronBell(sr, midi(76), 0.16, 0.24), sr);
      addMono(buf, 0.08, synthIronBell(sr, midi(69), 0.18, 0.24), sr);
      S.sell = softClip(buf);
    }

    // 17. Bastion Core Hit: harsh low fortress alarm + cracking stone/crystal
    {
      const buf = new Float32Array(Math.ceil(0.55 * sr));
      const crack = biquad(noiseBuf(0.12, sr, t => envAD(t, 0.12, 0.001, 2.1) * 0.55), sr, 'highpass', 1900, 0.9);
      const impact = synthTaiko(sr, 52, 0.32, 0.65);
      const warn1 = synthDarkBrass(sr, midi(46), 0.22, 0.45, 950);
      const warn2 = synthDarkBrass(sr, midi(45), 0.30, 0.48, 880);
      addMono(buf, 0, crack, sr);
      addMono(buf, 0, impact, sr);
      addMono(buf, 0, warn1, sr);
      addMono(buf, 0.18, warn2, sr);
      S.corehit = softClip(buf, 1.2);
    }

    // 18. Wave Start War-Horn: commanding dark brass fifth + deep war taiko
    {
      const buf = new Float32Array(Math.ceil(1.15 * sr));
      addMono(buf, 0.00, synthTaiko(sr, 58, 0.42, 0.65), sr);
      addMono(buf, 0.02, synthDarkBrass(sr, midi(38), 0.50, 0.34, 900), sr);
      addMono(buf, 0.02, synthDarkBrass(sr, midi(45), 0.50, 0.28, 1050), sr);
      addMono(buf, 0.34, synthTaiko(sr, 64, 0.38, 0.52), sr);
      addMono(buf, 0.34, synthDarkBrass(sr, midi(45), 0.72, 0.34, 1150), sr);
      addMono(buf, 0.34, synthDarkBrass(sr, midi(50), 0.72, 0.30, 1300), sr);
      S.horn = softClip(buf, 1.1);
    }

    // 19. Assault Repelled (Wave Clear): dignified iron-bell & low brass resolution
    {
      const buf = new Float32Array(Math.ceil(0.85 * sr));
      addMono(buf, 0.00, synthIronBell(sr, midi(62), 0.55, 0.28), sr);
      addMono(buf, 0.12, synthIronBell(sr, midi(69), 0.65, 0.32), sr);
      addMono(buf, 0.00, synthStrings(sr, [midi(50), midi(57), midi(62)], 0.80, 0.34, 980), sr);
      S.waveclear = softClip(buf);
    }

    // 20. Overlord Incoming (Boss Roar): abyssal dread-horn + tectonic rumble
    {
      const buf = new Float32Array(Math.ceil(1.45 * sr));
      const growl = osc(1.30, sr,
        t => 56 + 14 * fastSin(t * 5) * Math.exp(-0.9 * t) - 14 * t,
        ph => ((ph % 1) * 2 - 1) * 0.7 + fastSin(ph) * 0.5,
        t => Math.min(1, t / 0.10) * Math.exp(-1.4 * t) * 0.68);
      const lowGrowl = biquad(growl, sr, 'lowpass', 380, 1.4);
      const rumble = biquad(noiseBuf(1.25, sr, t => Math.min(1, t / 0.08) * Math.exp(-1.7 * t) * 0.55), sr, 'lowpass', 260, 0.9);
      const dread1 = synthDarkBrass(sr, midi(33), 1.15, 0.45, 650);
      const dread2 = synthDarkBrass(sr, midi(39), 1.15, 0.32, 720);
      addMono(buf, 0, synthTaiko(sr, 44, 0.55, 0.72), sr);
      addMono(buf, 0, lowGrowl, sr);
      addMono(buf, 0, rumble, sr);
      addMono(buf, 0.06, dread1, sr);
      addMono(buf, 0.08, dread2, sr);
      S.roar = softClip(buf, 1.35);
    }

    // 21. Bastion Held (Victory): solemn, hard-won dark orchestral brass & taiko cadence
    {
      const buf = new Float32Array(Math.ceil(2.20 * sr));
      addMono(buf, 0.00, synthTaiko(sr, 56, 0.38, 0.55), sr);
      addMono(buf, 0.24, synthTaiko(sr, 62, 0.35, 0.48), sr);
      addMono(buf, 0.50, synthTaiko(sr, 52, 0.55, 0.68), sr);
      addMono(buf, 0.00, synthDarkBrass(sr, midi(50), 0.28, 0.30, 1200), sr);
      addMono(buf, 0.24, synthDarkBrass(sr, midi(55), 0.28, 0.30, 1300), sr);
      addMono(buf, 0.50, synthDarkBrass(sr, midi(57), 0.32, 0.34, 1450), sr);
      addMono(buf, 0.80, synthDarkBrass(sr, midi(62), 1.25, 0.36, 1600), sr);
      addMono(buf, 0.80, synthStrings(sr, [midi(38), midi(50), midi(57), midi(66)], 1.35, 0.44, 1350), sr);
      addMono(buf, 0.82, synthIronBell(sr, midi(74), 1.10, 0.24), sr);
      addMono(buf, 0.96, synthIronBell(sr, midi(81), 1.00, 0.18), sr);
      S.win = softClip(buf, 1.1);
    }

    // 22. Bastion Fallen (Defeat): heavy tragic minor lament + funeral drum
    {
      const buf = new Float32Array(Math.ceil(2.15 * sr));
      addMono(buf, 0.00, synthTaiko(sr, 46, 0.60, 0.65), sr);
      addMono(buf, 0.00, synthDarkBrass(sr, midi(57), 0.45, 0.32, 950), sr);
      addMono(buf, 0.40, synthDarkBrass(sr, midi(53), 0.45, 0.30, 880), sr);
      addMono(buf, 0.80, synthDarkBrass(sr, midi(52), 0.45, 0.30, 820), sr);
      addMono(buf, 1.15, synthTaiko(sr, 42, 0.70, 0.55), sr);
      addMono(buf, 1.15, synthStrings(sr, [midi(38), midi(45), midi(50), midi(53)], 0.95, 0.44, 760), sr);
      addMono(buf, 1.15, synthIronBell(sr, midi(50), 0.90, 0.24), sr);
      S.lose = softClip(buf, 1.1);
    }

    return S;
  }

  // ---------- Serious 16-Bar BGM Compositions (A-section + B-section) ----------
  const BGM_SPECS = {
    // Menu: "墨守・夜陣 (Vigil Before Siege)" — Grave D Minor / Dorian (76 BPM, 16 bars)
    menu: {
      bpm: 76, bars: 16, vol: 0.46, wet: 0.46, style: 'vigil',
      chords: [
        [50, 53, 57, 62], [48, 52, 55, 60], [46, 50, 53, 58], [45, 50, 52, 57],
        [50, 53, 57, 62], [43, 50, 55, 58], [46, 50, 53, 57], [45, 49, 52, 57],
        [46, 50, 53, 58], [48, 52, 55, 60], [50, 53, 57, 64], [45, 52, 55, 60],
        [43, 50, 55, 58], [46, 50, 53, 58], [45, 50, 52, 57], [45, 49, 52, 57]
      ],
      bass: [38, 36, 34, 33, 38, 31, 34, 33, 34, 36, 38, 33, 31, 34, 33, 33],
      arpPattern: [0, 2, 1, 3, 2, 0, 3, 1],
      melody: [
        [0, 69, 2.0], [4, 72, 1.5], [7, 74, 0.5],
        [8, 72, 2.5], [14, 69, 1.0],
        [16, 65, 2.0], [20, 67, 1.5], [23, 69, 0.5],
        [24, 64, 3.5],
        [32, 69, 2.0], [36, 74, 2.0],
        [40, 70, 2.0], [44, 69, 1.5], [47, 67, 0.5],
        [48, 65, 2.0], [52, 67, 1.5], [55, 65, 0.5],
        [56, 64, 3.5],
        [64, 74, 2.0], [68, 77, 1.5], [71, 76, 0.5],
        [72, 72, 2.5], [78, 74, 1.0],
        [80, 76, 2.0], [84, 74, 1.5], [87, 72, 0.5],
        [88, 69, 3.5],
        [96, 70, 2.0], [100, 69, 1.5], [103, 67, 0.5],
        [104, 65, 2.0], [108, 69, 2.0],
        [112, 67, 2.0], [116, 65, 1.5], [119, 64, 0.5],
        [120, 64, 3.5]
      ]
    },

    // Theme 0 (Stages 1 & 2): "鉄壁の辺境 (Iron Frontier)" — Disciplined D Minor March (106 BPM, 16 bars)
    0: {
      bpm: 106, bars: 16, vol: 0.45, wet: 0.34, style: 'march',
      chords: [
        [50, 53, 57, 62], [50, 53, 57, 62], [46, 50, 53, 58], [48, 52, 55, 60],
        [50, 53, 57, 62], [43, 50, 55, 58], [46, 50, 53, 58], [45, 49, 52, 57],
        [46, 50, 53, 58], [48, 52, 55, 60], [50, 53, 57, 62], [45, 52, 57, 60],
        [43, 50, 55, 58], [46, 50, 53, 58], [48, 52, 55, 60], [45, 49, 52, 57]
      ],
      bass: [38, 38, 34, 36, 38, 31, 34, 33, 34, 36, 38, 33, 31, 34, 36, 33],
      arpPattern: [0, 1, 2, 3, 2, 1, 2, 3],
      melody: [
        [0, 62, 1.5], [3, 65, 0.5], [4, 69, 2.0],
        [8, 67, 1.0], [10, 65, 1.0], [12, 62, 2.0],
        [16, 65, 1.5], [19, 69, 0.5], [20, 70, 2.0],
        [24, 67, 2.0], [28, 64, 1.5],
        [32, 62, 1.5], [35, 65, 0.5], [36, 69, 1.5], [39, 72, 0.5],
        [40, 70, 1.5], [43, 69, 0.5], [44, 67, 2.0],
        [48, 65, 1.5], [51, 67, 0.5], [52, 69, 1.5], [55, 65, 0.5],
        [56, 64, 3.0], [62, 61, 1.0],
        [64, 70, 1.5], [67, 72, 0.5], [68, 74, 2.0],
        [72, 72, 1.5], [75, 70, 0.5], [76, 67, 2.0],
        [80, 69, 1.5], [83, 72, 0.5], [84, 74, 2.0],
        [88, 72, 2.0], [92, 69, 1.5],
        [96, 70, 1.0], [98, 69, 1.0], [100, 67, 1.0], [102, 65, 1.0],
        [104, 62, 1.5], [107, 65, 0.5], [108, 70, 2.0],
        [112, 67, 1.5], [115, 70, 0.5], [116, 72, 2.0],
        [120, 69, 2.0], [124, 64, 2.0]
      ]
    },

    // Theme 1 (Stages 3, 4, 7): "氷霧と瘴気 (Veil of Frost & Mire)" — Brooding A Minor / Phrygian (96 BPM, 16 bars)
    1: {
      bpm: 96, bars: 16, vol: 0.46, wet: 0.46, style: 'mist',
      chords: [
        [45, 52, 57, 60], [46, 52, 57, 60], [45, 52, 57, 60], [40, 47, 52, 55],
        [41, 48, 53, 57], [50, 53, 57, 60], [40, 47, 52, 56], [45, 52, 57, 60],
        [41, 48, 53, 57], [43, 50, 55, 59], [45, 52, 57, 60], [40, 47, 52, 55],
        [50, 53, 57, 60], [46, 50, 53, 58], [40, 47, 52, 55], [40, 47, 52, 56]
      ],
      bass: [33, 34, 33, 28, 29, 38, 28, 33, 29, 31, 33, 28, 38, 34, 28, 28],
      arpPattern: [0, 3, 2, 1, 0, 2, 3, 1],
      melody: [
        [0, 72, 2.0], [4, 71, 1.0], [6, 69, 1.0],
        [8, 70, 2.5], [14, 69, 1.0],
        [16, 64, 2.0], [20, 69, 1.5], [23, 71, 0.5],
        [24, 67, 3.5],
        [32, 69, 1.5], [35, 72, 0.5], [36, 76, 2.0],
        [40, 74, 1.5], [43, 72, 0.5], [44, 69, 2.0],
        [48, 68, 2.0], [52, 71, 2.0],
        [56, 69, 3.5],
        [64, 77, 1.5], [67, 76, 0.5], [68, 72, 2.0],
        [72, 74, 1.5], [75, 71, 0.5], [76, 67, 2.0],
        [80, 72, 1.5], [83, 76, 0.5], [84, 79, 2.0],
        [88, 76, 2.0], [92, 71, 1.5],
        [96, 74, 1.5], [99, 72, 0.5], [100, 69, 2.0],
        [104, 70, 2.0], [108, 69, 1.5], [111, 67, 0.5],
        [112, 64, 2.0], [116, 67, 1.5], [119, 68, 0.5],
        [120, 71, 2.0], [124, 68, 2.0]
      ]
    },

    // Theme 2 (Stages 5, 6, 8): "黒曜攻城戦 (Siege of Ash & Obsidian)" — Relentless E Minor (124 BPM, 16 bars)
    2: {
      bpm: 124, bars: 16, vol: 0.46, wet: 0.30, style: 'siege',
      chords: [
        [40, 47, 52, 55], [48, 52, 55, 60], [45, 52, 57, 60], [47, 54, 57, 63],
        [40, 47, 52, 55], [43, 50, 55, 59], [48, 52, 55, 60], [47, 54, 57, 63],
        [48, 55, 60, 64], [50, 54, 57, 62], [40, 47, 52, 55], [43, 50, 55, 59],
        [45, 52, 57, 60], [48, 52, 55, 60], [46, 52, 55, 59], [47, 54, 57, 63]
      ],
      bass: [28, 36, 33, 35, 28, 31, 36, 35, 36, 38, 28, 31, 33, 36, 30, 35],
      arpPattern: [0, 3, 1, 2, 0, 3, 2, 1],
      melody: [
        [0, 64, 1.0], [2, 64, 0.5], [3, 67, 0.5], [4, 66, 1.0], [6, 62, 1.0],
        [8, 64, 1.5], [11, 60, 0.5], [12, 60, 2.0],
        [16, 69, 1.5], [19, 67, 0.5], [20, 64, 1.5], [23, 60, 0.5],
        [24, 63, 2.0], [28, 59, 1.5],
        [32, 64, 1.0], [34, 67, 1.0], [36, 71, 1.5], [39, 69, 0.5],
        [40, 67, 1.5], [43, 66, 0.5], [44, 62, 2.0],
        [48, 64, 1.0], [50, 67, 1.0], [52, 69, 1.0], [54, 67, 1.0],
        [56, 66, 2.0], [60, 63, 2.0],
        [64, 72, 1.5], [67, 71, 0.5], [68, 67, 2.0],
        [72, 74, 1.5], [75, 72, 0.5], [76, 69, 2.0],
        [80, 76, 1.5], [83, 74, 0.5], [84, 71, 2.0],
        [88, 74, 2.0], [92, 71, 1.5],
        [96, 72, 1.0], [98, 71, 1.0], [100, 69, 1.0], [102, 67, 1.0],
        [104, 64, 1.5], [107, 67, 0.5], [108, 72, 2.0],
        [112, 71, 1.5], [115, 69, 0.5], [116, 67, 1.5], [119, 66, 0.5],
        [120, 66, 2.0], [124, 63, 2.0]
      ]
    }
  };

  function renderBgm(spec) {
    const sr = SR_BGM;
    const beat = 60 / spec.bpm;
    const eighth = beat / 2;
    const totalSec = spec.bars * 4 * beat;
    const n = Math.ceil(totalSec * sr);
    const L = new Float32Array(n);
    const R = new Float32Array(n);

    // Cache repeated chord pads, koto notes, and bass notes within a track
    const padMemo = {};
    const kotoMemo = {};
    const bassMemo = {};

    const taikoLow = synthTaiko(sr, spec.style === 'siege' ? 50 : 54, 0.36, spec.style === 'vigil' ? 0.44 : 0.62);
    const taikoMid = synthTaiko(sr, 78, 0.24, spec.style === 'siege' ? 0.46 : 0.34);
    const rim = synthRim(sr, spec.style === 'siege' ? 0.24 : 0.18);
    const snare = synthSnare(sr, spec.style === 'siege' ? 0.34 : 0.22);
    const hatClosed = synthHat(sr, 0.055, spec.style === 'siege' ? 0.14 : 0.09);

    function getBass(mNote, durSec, brightHz) {
      const k = mNote + ':' + Math.round(durSec * 100) + ':' + brightHz;
      if (!bassMemo[k]) bassMemo[k] = synthSubBass(sr, midi(mNote), durSec, 1.0, brightHz);
      return bassMemo[k];
    }
    function getKoto(mNote, durSec, damp) {
      const k = mNote + ':' + Math.round(durSec * 100) + ':' + damp;
      if (!kotoMemo[k]) kotoMemo[k] = synthKoto(sr, midi(mNote), durSec, 1.0, damp);
      return kotoMemo[k];
    }

    for (let bar = 0; bar < spec.bars; bar++) {
      const barT = bar * 4 * beat;
      const isB = bar >= 8;
      const chord = spec.chords[bar % spec.chords.length];
      const bassNote = spec.bass[bar % spec.bass.length];

      // 1. Dark bowed string pad (cached per chord+cutHz)
      const padVol = spec.style === 'vigil' ? (isB ? 0.36 : 0.28) : (isB ? 0.28 : 0.21);
      const padCut = spec.style === 'siege' ? (isB ? 1150 : 950) : (isB ? 920 : 760);
      const padKey = chord.join(',') + ':' + padCut;
      if (!padMemo[padKey]) {
        padMemo[padKey] = synthStrings(sr, chord.map(midi), 4 * beat + 0.35, 1.0, padCut);
      }
      addLoopStereo(L, R, barT, padMemo[padKey], sr, bar % 2 === 0 ? -0.22 : 0.22, padVol);

      // 2. Deep Bassline
      if (spec.style === 'vigil') {
        addLoopStereo(L, R, barT, getBass(bassNote, 3.8 * beat, 280), sr, 0, 0.34);
      } else if (spec.style === 'siege') {
        for (let k = 0; k < 8; k++) {
          const note = (k === 3 || k === 7) ? bassNote + 12 : bassNote;
          const acc = (k % 2 === 0) ? (isB ? 0.38 : 0.32) : 0.22;
          addLoopStereo(L, R, barT + k * eighth, getBass(note, eighth * 0.88, 540), sr, 0, acc);
        }
      } else if (spec.style === 'mist') {
        const pattern = [[0, 1.8, 0.36], [2.0, 1.0, 0.22], [3.0, 0.9, 0.28]];
        for (const [bOff, dB, v] of pattern) {
          addLoopStereo(L, R, barT + bOff * beat, getBass(bassNote, dB * beat, 340), sr, 0, v);
        }
      } else {
        const pattern = [[0, 0.9, bassNote, 0.36], [1, 0.85, bassNote, 0.24], [2, 0.9, bassNote + 7, 0.30], [3, 0.85, bassNote, 0.26]];
        for (const [bOff, dB, mn, v] of pattern) {
          addLoopStereo(L, R, barT + bOff * beat, getBass(mn, dB * beat, 420), sr, 0, v);
        }
      }

      // 3. Karplus-Strong Koto / Biwa tactical ostinato
      const kotoSteps = spec.style === 'vigil' ? 4 : 8;
      const stepDur = (4 * beat) / kotoSteps;
      const damp = spec.style === 'siege' ? 0.988 : 0.994;
      const kVol = (spec.style === 'vigil' ? 0.22 : (spec.style === 'mist' ? 0.20 : 0.17)) * (isB ? 1.12 : 0.95);
      for (let k = 0; k < kotoSteps; k++) {
        const idx = spec.arpPattern[k % spec.arpPattern.length] % chord.length;
        const mNote = chord[idx] + 12;
        const pan = (k % 2 === 0 ? -0.48 : 0.48);
        addLoopStereo(L, R, barT + k * stepDur, getKoto(mNote, stepDur * 1.9, damp), sr, pan, kVol);
      }

      // 4. War Percussion
      if (spec.style === 'vigil') {
        if (bar % 2 === 0) addLoopStereo(L, R, barT + 0 * beat, taikoLow, sr, -0.08, 0.80);
        if (isB) {
          addLoopStereo(L, R, barT + 2.5 * beat, taikoMid, sr, 0.14, 0.55);
          if (bar % 2 === 1) addLoopStereo(L, R, barT + 3.5 * beat, rim, sr, -0.22, 0.60);
        }
      } else if (spec.style === 'march') {
        addLoopStereo(L, R, barT + 0 * beat, taikoLow, sr, 0, 0.95);
        addLoopStereo(L, R, barT + 1 * beat, rim, sr, 0.20, 0.85);
        addLoopStereo(L, R, barT + 2 * beat, taikoLow, sr, 0, 0.88);
        addLoopStereo(L, R, barT + 2.5 * beat, taikoMid, sr, -0.15, 0.72);
        addLoopStereo(L, R, barT + 3 * beat, snare, sr, -0.10, isB ? 0.95 : 0.70);
        if (isB) {
          for (let k = 0; k < 8; k++) {
            addLoopStereo(L, R, barT + k * eighth, hatClosed, sr, 0.24, k % 2 === 0 ? 0.6 : 0.9);
          }
        }
        if (bar === 7 || bar === 15) {
          addLoopStereo(L, R, barT + 3.25 * beat, taikoMid, sr, -0.18, 0.82);
          addLoopStereo(L, R, barT + 3.5 * beat, snare, sr, 0.12, 0.88);
          addLoopStereo(L, R, barT + 3.75 * beat, taikoLow, sr, 0, 0.92);
        }
      } else if (spec.style === 'mist') {
        addLoopStereo(L, R, barT + 0 * beat, taikoLow, sr, -0.05, isB ? 0.88 : 0.68);
        addLoopStereo(L, R, barT + 2.5 * beat, taikoMid, sr, 0.16, isB ? 0.72 : 0.50);
        if (bar % 2 === 1 || isB) addLoopStereo(L, R, barT + 3 * beat, rim, sr, -0.24, 0.78);
        if (isB) {
          addLoopStereo(L, R, barT + 1.5 * beat, rim, sr, 0.26, 0.58);
          addLoopStereo(L, R, barT + 3.5 * beat, taikoMid, sr, -0.16, 0.62);
        }
      } else if (spec.style === 'siege') {
        addLoopStereo(L, R, barT + 0 * beat, taikoLow, sr, 0, 1.05);
        addLoopStereo(L, R, barT + 0.5 * beat, taikoMid, sr, -0.18, 0.65);
        addLoopStereo(L, R, barT + 1 * beat, snare, sr, -0.08, 0.98);
        addLoopStereo(L, R, barT + 1.5 * beat, rim, sr, 0.24, 0.72);
        addLoopStereo(L, R, barT + 2 * beat, taikoLow, sr, 0, 1.00);
        addLoopStereo(L, R, barT + 2.5 * beat, taikoLow, sr, 0, 0.86);
        addLoopStereo(L, R, barT + 3 * beat, snare, sr, -0.08, 1.05);
        for (let k = 0; k < 8; k++) {
          addLoopStereo(L, R, barT + k * eighth, hatClosed, sr, 0.25, k % 2 === 0 ? 0.75 : 1.0);
        }
        if (bar === 7 || bar === 15) {
          addLoopStereo(L, R, barT + 3.25 * beat, taikoMid, sr, -0.2, 0.90);
          addLoopStereo(L, R, barT + 3.5 * beat, snare, sr, 0.12, 0.92);
          addLoopStereo(L, R, barT + 3.75 * beat, snare, sr, -0.12, 0.98);
        }
      }
    }

    // 5. Lead Melodic Voice (16-bar thematic arc)
    for (const [step8, mNote, durBeats] of spec.melody) {
      const startSec = step8 * eighth;
      const durSec = durBeats * beat + 0.08;
      const inB = step8 >= 64;
      if (spec.style === 'vigil') {
        const flute = synthWind(sr, midi(mNote), durSec + 0.22, inB ? 0.28 : 0.24);
        addLoopStereo(L, R, startSec, flute, sr, 0.14, 1.0);
        if (inB) {
          const lowStr = synthStrings(sr, [midi(mNote - 12)], durSec + 0.18, 0.16, 900);
          addLoopStereo(L, R, startSec, lowStr, sr, -0.18, 1.0);
        }
      } else if (spec.style === 'mist') {
        const flute = synthWind(sr, midi(mNote), durSec + 0.18, 0.25);
        addLoopStereo(L, R, startSec, flute, sr, 0.16, 1.0);
        addLoopStereo(L, R, startSec, getKoto(mNote, durSec * 0.9, 0.993), sr, -0.16, 0.14);
      } else if (spec.style === 'siege') {
        const brass = synthDarkBrass(sr, midi(mNote), durSec, inB ? 0.30 : 0.25, inB ? 1750 : 1450);
        const str = synthStrings(sr, [midi(mNote + 12)], durSec, inB ? 0.18 : 0.11, 1800);
        addLoopStereo(L, R, startSec, brass, sr, -0.10, 1.0);
        addLoopStereo(L, R, startSec, str, sr, 0.14, 1.0);
      } else {
        const brass = synthDarkBrass(sr, midi(mNote), durSec, inB ? 0.28 : 0.24, inB ? 1550 : 1300);
        const wind = synthWind(sr, midi(mNote + 12), durSec, inB ? 0.14 : 0.08);
        addLoopStereo(L, R, startSec, brass, sr, -0.08, 1.0);
        addLoopStereo(L, R, startSec, wind, sr, 0.14, 1.0);
      }
    }

    applyLoopAmbience(L, R, sr, spec.wet);
    softClip(L, 1.06);
    softClip(R, 1.06);
    return { L, R };
  }

  function makeHowlMono(samples, sr, loop) {
    if (!window.Howl) return null;
    return new Howl({ src: [encodeWavUrl(samples, null, sr)], format: ['wav'], loop: !!loop });
  }

  function makeHowlStereo(L, R, sr, loop) {
    if (!window.Howl) return null;
    return new Howl({ src: [encodeWavUrl(L, R, sr)], format: ['wav'], loop: !!loop });
  }

  function getOrBuildBgm(themeKey) {
    const key = String(themeKey);
    if (bgmCache[key]) return bgmCache[key];
    const spec = BGM_SPECS[themeKey] || BGM_SPECS[0];
    const { L, R } = renderBgm(spec);
    const h = makeHowlStereo(L, R, SR_BGM, true);
    if (h) bgmCache[key] = { howl: h, vol: spec.vol };
    return bgmCache[key] || null;
  }

  function init() {
    if (ready || initFailed) return;
    if (!window.Howl) return;
    try {
      const S = buildSfx();
      for (const k in S) howls[k] = makeHowlMono(S[k], SR_SFX, false);
      ready = true;
    } catch (e) {
      initFailed = true;
    }
  }

  const PITCH_VARIED = new Set(['shoot', 'cannon', 'mortar', 'hit', 'pop', 'zap', 'frost', 'poison', 'boom', 'sniper']);

  function play(name, vol) {
    if (!enabled || !ready) return;
    const h = howls[name];
    if (!h) return;
    const now = performance.now();
    const min = (name === 'roar' || name === 'corehit' || name === 'win' || name === 'lose' || name === 'horn')
      ? 140
      : (name === 'frost' || name === 'poison' ? 950 : 48);
    if (lastPlayed[name] && now - lastPlayed[name] < min) return;
    lastPlayed[name] = now;
    try {
      const id = h.play();
      h.volume(vol != null ? vol : 0.78, id);
      if (PITCH_VARIED.has(name)) {
        h.rate(0.95 + Math.random() * 0.10, id);
      }
    } catch (e) { /* noop */ }
  }

  function startBgm(themeKey) {
    bgmTheme = themeKey;
    if (!enabled || !ready) {
      stopCurrentBgmHowl();
      return;
    }
    const key = String(themeKey);
    if (bgmHowl && bgmPlayingKey === key && (bgmHowl.playing() || bgmHowl.state() === 'loading')) return;
    stopCurrentBgmHowl();
    try {
      const entry = getOrBuildBgm(themeKey);
      if (entry && entry.howl) {
        bgmHowl = entry.howl;
        bgmPlayingKey = key;
        bgmHowl.off('play');
        bgmHowl.volume(0);
        bgmHowl.once('play', () => {
          if (bgmHowl === entry.howl && enabled) {
            entry.howl.fade(0, entry.vol, 550);
          }
        });
        bgmHowl.play();
      }
    } catch (e) {
      bgmHowl = null;
      bgmPlayingKey = null;
    }
  }

  function stopCurrentBgmHowl() {
    if (bgmHowl) {
      try { bgmHowl.stop(); } catch (e) { /* noop */ }
      bgmHowl = null;
      bgmPlayingKey = null;
    }
  }

  function stopBgm() {
    bgmTheme = null;
    bgmPausedForHidden = false;
    stopCurrentBgmHowl();
  }

  function setBgmDucked(ducked) {
    if (!bgmHowl || !enabled || bgmPlayingKey == null) return;
    const entry = bgmCache[bgmPlayingKey];
    if (!entry) return;
    try {
      const target = ducked ? entry.vol * 0.30 : entry.vol;
      bgmHowl.fade(bgmHowl.volume(), target, 260);
    } catch (e) { /* noop */ }
  }

  function setEnabled(on) {
    enabled = !!on;
    if (!enabled) {
      stopCurrentBgmHowl();
      for (const k in howls) { try { howls[k].stop(); } catch (e) { /* noop */ } }
    } else if (ready && bgmTheme !== null) {
      startBgm(bgmTheme);
    }
  }

  function unlock() {
    if (!ready && !initFailed) init();
    if (ready && enabled && bgmTheme !== null && (!bgmHowl || (!bgmHowl.playing() && bgmHowl.state() !== 'loading'))) {
      startBgm(bgmTheme);
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (bgmHowl && bgmHowl.playing()) {
          try { bgmHowl.pause(); bgmPausedForHidden = true; } catch (e) { /* noop */ }
        }
      } else if (bgmPausedForHidden) {
        bgmPausedForHidden = false;
        if (enabled && bgmHowl && bgmTheme !== null) {
          try { bgmHowl.play(); } catch (e) { /* noop */ }
        }
      }
    });
  }

  return {
    init, play, startBgm, stopBgm, setBgmDucked, setEnabled, unlock,
    get ready() { return ready; },
    get enabled() { return enabled; },
    _diag: { buildSfx, renderBgm, BGM_SPECS }
  };
})();
