// 오디오 → 시계열 특징(온셋 강도, 음역 중심, 음량) + BPM/오프셋 추정
(function (root) {
  'use strict';

  const TARGET_SR = 22050;
  const N_FFT = 1024;
  const HOP = 256;
  const N_MEL = 40;
  const DIVISION = 4; // 한 박당 틱 수(16분음표)

  function toMono(channels, sr) {
    const step = Math.max(1, Math.round(sr / TARGET_SR));
    const n = Math.floor(channels[0].length / step);
    const out = new Float32Array(n);
    const scale = 1 / (step * channels.length);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let c = 0; c < channels.length; c++) {
        const ch = channels[c];
        for (let j = 0; j < step; j++) s += ch[i * step + j];
      }
      out[i] = s * scale;
    }
    return { samples: out, sr: sr / step };
  }

  function makeFFT(n) {
    const bits = Math.log2(n);
    const rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if ((i >> b) & 1) r |= 1 << (bits - 1 - b);
      rev[i] = r;
    }
    const cos = new Float32Array(n / 2);
    const sin = new Float32Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      cos[i] = Math.cos((2 * Math.PI * i) / n);
      sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    return function (re, im) {
      for (let i = 0; i < n; i++) {
        const j = rev[i];
        if (j > i) {
          let t = re[i]; re[i] = re[j]; re[j] = t;
          t = im[i]; im[i] = im[j]; im[j] = t;
        }
      }
      for (let size = 2; size <= n; size <<= 1) {
        const half = size >> 1;
        const step = n / size;
        for (let i = 0; i < n; i += size) {
          for (let j = 0, k = 0; j < half; j++, k += step) {
            const wr = cos[k], wi = -sin[k];
            const a = i + j, b = a + half;
            const tr = re[b] * wr - im[b] * wi;
            const ti = re[b] * wi + im[b] * wr;
            re[b] = re[a] - tr; im[b] = im[a] - ti;
            re[a] += tr; im[a] += ti;
          }
        }
      }
    };
  }

  // 삼각형 멜 필터뱅크 (40Hz ~ 10kHz)
  function melFilters(sr, nBins, nMel) {
    const hz2mel = (h) => 2595 * Math.log10(1 + h / 700);
    const mel2hz = (m) => 700 * (Math.pow(10, m / 2595) - 1);
    const lo = hz2mel(40), hi = hz2mel(Math.min(10000, sr / 2));
    const pts = [];
    for (let i = 0; i < nMel + 2; i++) pts.push((mel2hz(lo + ((hi - lo) * i) / (nMel + 1)) * 2 * nBins) / sr);
    const filters = [];
    for (let m = 0; m < nMel; m++) {
      const a = pts[m], c = pts[m + 1], b = pts[m + 2];
      const start = Math.max(1, Math.floor(a)), end = Math.min(nBins - 1, Math.ceil(b));
      const w = new Float32Array(end - start + 1);
      for (let k = start; k <= end; k++) w[k - start] = Math.max(0, k <= c ? (k - a) / (c - a) : (b - k) / (b - c));
      filters.push({ start, w });
    }
    return filters;
  }

  function median(buf, n) {
    for (let i = 1; i < n; i++) {
      const v = buf[i];
      let j = i - 1;
      while (j >= 0 && buf[j] > v) { buf[j + 1] = buf[j]; j--; }
      buf[j + 1] = v;
    }
    return buf[n >> 1];
  }

  // 중앙값 필터 기반 타악/화성 분리(HPSS) 후 각각의 온셋 강도.
  // 시간축으로 이어지는 성분은 화성, 주파수축으로 퍼진 성분은 타악으로 본다.
  function hpssOnsets(mel, nFrames, nMel) {
    const T = 8, F = 3;
    const perc = new Float32Array(nFrames), harm = new Float32Array(nFrames);
    const prevP = new Float32Array(nMel), prevH = new Float32Array(nMel);
    const tb = new Float32Array(2 * T + 1), fb = new Float32Array(2 * F + 1);
    let max = 0;
    for (let f = 0; f < nFrames; f++) {
      let p = 0, h = 0;
      for (let m = 0; m < nMel; m++) {
        let n = 0;
        for (let k = Math.max(0, f - T); k <= Math.min(nFrames - 1, f + T); k++) tb[n++] = mel[k * nMel + m];
        const H = median(tb, n);
        n = 0;
        for (let j = Math.max(0, m - F); j <= Math.min(nMel - 1, m + F); j++) fb[n++] = mel[f * nMel + j];
        const P = median(fb, n);
        const x = mel[f * nMel + m];
        const mask = (P * P) / (H * H + P * P + 1e-12);
        const lp = Math.log1p(x * mask), lh = Math.log1p(x * (1 - mask));
        if (lp > prevP[m]) p += lp - prevP[m];
        if (lh > prevH[m]) h += lh - prevH[m];
        prevP[m] = lp; prevH[m] = lh;
      }
      if (f > 0) { perc[f] = p; harm[f] = h; if (p > max) max = p; if (h > max) max = h; }
    }
    if (max > 0) for (let f = 0; f < nFrames; f++) { perc[f] /= max; harm[f] /= max; }
    return { perc, harm };
  }

  function extract(samples, sr) {
    const nFrames = Math.floor((samples.length - N_FFT) / HOP) + 1;
    if (nFrames < 64) throw new Error('오디오가 너무 짧습니다.');
    const bins = N_FFT / 2;
    const fft = makeFFT(N_FFT);
    const win = new Float32Array(N_FFT);
    for (let i = 0; i < N_FFT; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT);
    const re = new Float32Array(N_FFT);
    const im = new Float32Array(N_FFT);
    const prev = new Float32Array(bins);
    const env = new Float32Array(nFrames);
    const centroid = new Float32Array(nFrames);
    const rms = new Float32Array(nFrames);
    const filters = melFilters(sr, bins, N_MEL);
    const mel = new Float32Array(nFrames * N_MEL);
    const chroma = new Float32Array(nFrames * 12);
    const mag = new Float32Array(bins);
    const pitchClass = new Int8Array(bins).fill(-1);
    for (let k = 1; k < bins; k++) {
      const hz = (k * sr) / N_FFT;
      if (hz >= 65 && hz <= 2100) pitchClass[k] = ((Math.round(12 * Math.log2(hz / 261.63)) % 12) + 12) % 12;
    }

    let maxEnv = 0;
    for (let f = 0; f < nFrames; f++) {
      const off = f * HOP;
      let sq = 0;
      for (let i = 0; i < N_FFT; i++) {
        const s = samples[off + i];
        sq += s * s;
        re[i] = s * win[i];
        im[i] = 0;
      }
      rms[f] = Math.sqrt(sq / N_FFT);
      fft(re, im);
      // 로그 스펙트럼의 양의 변화량(스펙트럼 플럭스)과, 그 변화가 일어난 음역의 중심
      let flux = 0, cw = 0;
      for (let k = 1; k < bins; k++) {
        mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
        if (pitchClass[k] >= 0) chroma[f * 12 + pitchClass[k]] += mag[k];
        const m = Math.log1p(mag[k]);
        const d = m - prev[k];
        prev[k] = m;
        if (d > 0) { flux += d; cw += d * Math.log2(k); }
      }
      for (let m = 0; m < N_MEL; m++) {
        const flt = filters[m];
        let v = 0;
        for (let i = 0; i < flt.w.length; i++) v += flt.w[i] * mag[flt.start + i];
        mel[f * N_MEL + m] = v;
      }
      if (f > 0) {
        env[f] = flux;
        centroid[f] = flux > 0 ? cw / flux : 0;
        if (flux > maxEnv) maxEnv = flux;
      }
    }
    if (maxEnv > 0) for (let f = 0; f < nFrames; f++) env[f] /= maxEnv;

    const { perc, harm } = hpssOnsets(mel, nFrames, N_MEL);

    return {
      env, centroid, rms, perc, harm, mel, chroma,
      nMel: N_MEL,
      frameRate: sr / HOP,
      t0: N_FFT / 2 / sr,
      duration: samples.length / sr,
    };
  }

  function prefixSum(a) {
    const p = new Float64Array(a.length + 1);
    for (let i = 0; i < a.length; i++) p[i + 1] = p[i] + a[i];
    return p;
  }

  // 국소 평균을 뺀 온셋 강도(템포 추정용)
  function novelty(env, frameRate) {
    const n = env.length;
    const w = Math.round(frameRate * 0.5);
    const p = prefixSum(env);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - w), b = Math.min(n, i + w + 1);
      const v = env[i] - (p[b] - p[a]) / (b - a);
      out[i] = v > 0 ? v : 0;
    }
    return out;
  }

  // 온셋 강도를 박 주기로 접어 쌓았을 때 한 위상에 얼마나 몰리는지
  function fold(nov, periodFrames, nBins) {
    const hist = new Float64Array(nBins);
    const inc = 1 / periodFrames;
    let ph = 0;
    for (let i = 0; i < nov.length; i++) {
      hist[(ph * nBins) | 0] += nov[i];
      ph += inc;
      if (ph >= 1) ph -= 1;
    }
    return hist;
  }

  function foldScore(nov, periodFrames) {
    const B = 32;
    const h = fold(nov, periodFrames, B);
    let best = 0;
    for (let b = 0; b < B; b++) {
      const s = h[b] + 0.5 * (h[(b + B - 1) % B] + h[(b + 1) % B]);
      if (s > best) best = s;
    }
    return best;
  }

  function estimateTempo(env, frameRate, t0) {
    const nov = novelty(env, frameRate);
    const n = nov.length;

    // 1) 자기상관으로 대략적인 BPM
    const minLag = Math.floor((frameRate * 60) / 200);
    const maxLag = Math.ceil((frameRate * 60) / 60);
    const ac = new Float64Array(2 * maxLag + 1);
    for (let lag = minLag; lag <= 2 * maxLag; lag++) {
      let s = 0;
      for (let i = 0; i + lag < n; i++) s += nov[i] * nov[i + lag];
      ac[lag] = s;
    }
    let coarse = 120, bestScore = -1;
    for (let lag = minLag; lag <= maxLag; lag++) {
      const bpm = (frameRate * 60) / lag;
      const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 135) / 0.6, 2));
      const s = (ac[lag] + 0.5 * ac[2 * lag]) * prior;
      if (s > bestScore) { bestScore = s; coarse = bpm; }
    }

    // 2) 곡 전체에서 격자가 밀리지 않도록 0.02 BPM 단위로 정밀 탐색
    let bpm = coarse, fine = -1;
    for (let c = coarse * 0.95; c <= coarse * 1.05; c += 0.02) {
      const s = foldScore(nov, (frameRate * 60) / c);
      if (s > fine) { fine = s; bpm = c; }
    }
    const r = Math.round(bpm);
    if (Math.abs(bpm - r) <= 0.25 && foldScore(nov, (frameRate * 60) / r) >= 0.95 * fine) bpm = r;
    else bpm = Math.round(bpm * 100) / 100;

    // 3) 위상 → 첫 박의 시각
    const B = 128;
    const period = (frameRate * 60) / bpm;
    const h = fold(nov, period, B);
    let pb = 0;
    for (let b = 1; b < B; b++) if (h[b] > h[pb]) pb = b;
    const l = h[(pb + B - 1) % B], c = h[pb], rr = h[(pb + 1) % B];
    const denom = l - 2 * c + rr;
    const shift = denom !== 0 ? (0.5 * (l - rr)) / denom : 0;
    const beatSec = 60 / bpm;
    let offset = ((pb + 0.5 + shift) / B) * beatSec + t0;
    offset = ((offset % beatSec) + beatSec) % beatSec;

    return { bpm, offset };
  }

  function analyze(channels, sampleRate) {
    const mono = toMono(channels, sampleRate);
    const feat = extract(mono.samples, mono.sr);
    const tempo = estimateTempo(feat.env, feat.frameRate, feat.t0);
    feat.bpm = tempo.bpm;
    feat.offset = tempo.offset;
    return feat;
  }

  // 프레임 특징을 채보와 같은 틱 격자로 모은다. 틱 하나가 시퀀스 모델의 입력 한 칸.
  function grid(feat, bpm, offset) {
    const tickSec = 60 / bpm / DIVISION;
    const nTicks = Math.max(0, Math.floor((feat.duration - offset) / tickSec));
    const { nMel, frameRate, t0 } = feat;
    const nFrames = feat.env.length;
    const mel = new Float32Array(nTicks * nMel);
    const chroma = new Float32Array(nTicks * 12);
    const perc = new Float32Array(nTicks), harm = new Float32Array(nTicks), rms = new Float32Array(nTicks);
    for (let t = 0; t < nTicks; t++) {
      const center = offset + t * tickSec;
      const fa = Math.max(0, Math.round((center - tickSec / 2 - t0) * frameRate));
      const fb = Math.min(nFrames, Math.max(fa + 1, Math.round((center + tickSec / 2 - t0) * frameRate)));
      if (fa >= nFrames) break;
      for (let f = fa; f < fb; f++) {
        for (let m = 0; m < nMel; m++) mel[t * nMel + m] += feat.mel[f * nMel + m];
        for (let c = 0; c < 12; c++) chroma[t * 12 + c] += feat.chroma[f * 12 + c];
        rms[t] += feat.rms[f];
        if (feat.perc[f] > perc[t]) perc[t] = feat.perc[f];
        if (feat.harm[f] > harm[t]) harm[t] = feat.harm[f];
      }
      const n = fb - fa;
      for (let m = 0; m < nMel; m++) mel[t * nMel + m] = Math.log1p(mel[t * nMel + m] / n);
      let norm = 0;
      for (let c = 0; c < 12; c++) norm += chroma[t * 12 + c] * chroma[t * 12 + c];
      norm = Math.sqrt(norm) || 1;
      for (let c = 0; c < 12; c++) chroma[t * 12 + c] /= norm;
      rms[t] /= n;
    }
    return { bpm, offset, division: DIVISION, nTicks, nMel, mel, chroma, perc, harm, rms };
  }

  const api = { analyze, grid, prefixSum };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RNNAnalyzer = api;
})(typeof self !== 'undefined' ? self : this);
