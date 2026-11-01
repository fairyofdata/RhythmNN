// 틱 격자 특징 → 곡 구조(구간 경계, 반복, 세기).
// 박 단위 화성(크로마)+음색(멜) 벡터의 자기유사도 행렬에서
//   - 체커보드 커널로 구간 경계를,
//   - 대각선 방향 줄무늬로 "몇 박 전과 같은 내용인가"를 찾는다.
(function (root) {
  'use strict';

  const BEAT = 4;          // 한 박의 틱 수
  const KERNEL = 16;       // 경계 검출 커널 반폭(박)
  const MIN_SECTION = 16;  // 구간 최소 길이이자 반복으로 인정하는 최소 거리(박)
  const STRIPE = 8;        // 반복 판정 시 앞뒤로 함께 보는 박 수
  const REPEAT_SIM = 0.6;  // 줄무늬 평균 유사도가 이 이상이면 반복

  // 박마다 [크로마 12 + 멜 nMel] 벡터. 차원별 표준화 후 두 부분을 각각 같은 비중으로 맞춘다.
  function beatFeatures(grid) {
    const n = Math.floor(grid.nTicks / BEAT);
    const nMel = grid.nMel, D = 12 + nMel;
    const F = new Float32Array(n * D);
    const energy = new Float32Array(n);
    for (let b = 0; b < n; b++) {
      for (let k = 0; k < BEAT; k++) {
        const t = b * BEAT + k;
        for (let c = 0; c < 12; c++) F[b * D + c] += grid.chroma[t * 12 + c];
        for (let m = 0; m < nMel; m++) F[b * D + 12 + m] += grid.mel[t * nMel + m];
        energy[b] += grid.rms[t] / BEAT;
      }
    }
    for (let d = 0; d < D; d++) {
      let mean = 0, sq = 0;
      for (let b = 0; b < n; b++) mean += F[b * D + d];
      mean /= n || 1;
      for (let b = 0; b < n; b++) { const v = F[b * D + d] - mean; sq += v * v; }
      const std = Math.sqrt(sq / (n || 1)) || 1;
      for (let b = 0; b < n; b++) F[b * D + d] = (F[b * D + d] - mean) / std;
    }
    for (let b = 0; b < n; b++) {
      for (const [from, to] of [[0, 12], [12, D]]) {
        let norm = 0;
        for (let d = from; d < to; d++) norm += F[b * D + d] * F[b * D + d];
        norm = Math.sqrt(2 * norm) || 1;
        for (let d = from; d < to; d++) F[b * D + d] /= norm;
      }
    }
    return { n, D, F, energy };
  }

  function smooth(F, n, D, w) {
    const G = new Float32Array(n * D);
    for (let b = 0; b < n; b++) {
      let norm = 0;
      for (let d = 0; d < D; d++) {
        let s = 0;
        for (let k = Math.max(0, b - w); k <= Math.min(n - 1, b + w); k++) s += F[k * D + d];
        G[b * D + d] = s;
        norm += s * s;
      }
      norm = Math.sqrt(norm) || 1;
      for (let d = 0; d < D; d++) G[b * D + d] /= norm;
    }
    return G;
  }

  function similarity(F, n, D) {
    const S = new Float32Array(n * n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= i; j++) {
        let s = 0;
        for (let d = 0; d < D; d++) s += F[i * D + d] * F[j * D + d];
        S[i * n + j] = S[j * n + i] = s;
      }
    }
    return S;
  }

  // 체커보드 커널: 앞뒤 구간 내부는 닮고 서로는 다를수록 값이 크다
  function novelty(S, n) {
    const taper = new Float32Array(2 * KERNEL);
    for (let i = 0; i < 2 * KERNEL; i++) {
      const x = (i - KERNEL + 0.5) / (KERNEL / 2);
      taper[i] = Math.exp(-0.5 * x * x);
    }
    const nov = new Float32Array(n);
    for (let b = 0; b < n; b++) {
      let s = 0;
      for (let i = -KERNEL; i < KERNEL; i++) {
        if (b + i < 0 || b + i >= n) continue;
        for (let j = -KERNEL; j < KERNEL; j++) {
          if (b + j < 0 || b + j >= n) continue;
          const sign = (i < 0) === (j < 0) ? 1 : -1;
          s += sign * taper[i + KERNEL] * taper[j + KERNEL] * S[(b + i) * n + b + j];
        }
      }
      nov[b] = s;
    }
    return nov;
  }

  function boundaries(nov, n) {
    let mean = 0, sq = 0;
    for (let b = 0; b < n; b++) mean += nov[b];
    mean /= n || 1;
    for (let b = 0; b < n; b++) sq += (nov[b] - mean) * (nov[b] - mean);
    const threshold = mean + 0.5 * Math.sqrt(sq / (n || 1));
    const peaks = [];
    for (let b = MIN_SECTION; b <= n - MIN_SECTION; b++) {
      if (nov[b] < threshold) continue;
      let isMax = true;
      for (let k = Math.max(0, b - 8); k <= Math.min(n - 1, b + 8) && isMax; k++) if (nov[k] > nov[b]) isMax = false;
      if (isMax) peaks.push(b);
    }
    peaks.sort((a, b) => nov[b] - nov[a]);
    const picked = [];
    for (const p of peaks) if (picked.every((q) => Math.abs(q - p) >= MIN_SECTION)) picked.push(p);
    return picked.sort((a, b) => a - b);
  }

  // 박마다 "lag박 전과 같은 내용"인 lag를 찾는다. 한 박이 아니라 앞뒤 STRIPE박이 나란히 닮아야 한다.
  function repeats(S, n) {
    const lagOf = new Int32Array(n);
    const simOf = new Float32Array(n);
    for (let lag = MIN_SECTION; lag < n; lag++) {
      // 대각선 (b, b-lag)을 따라 이동 평균
      let sum = 0, cnt = 0;
      const at = (b) => S[b * n + b - lag];
      for (let b = lag; b < Math.min(n, lag + STRIPE + 1); b++) { sum += at(b); cnt++; }
      for (let b = lag; b < n; b++) {
        const sim = sum / cnt;
        if (cnt > STRIPE && sim > simOf[b]) { simOf[b] = sim; lagOf[b] = lag; }
        const add = b + STRIPE + 1, drop = b - STRIPE;
        if (add < n) { sum += at(add); cnt++; }
        if (drop >= lag) { sum -= at(drop); cnt--; }
      }
    }
    for (let b = 0; b < n; b++) if (simOf[b] < REPEAT_SIM) lagOf[b] = 0;
    return { lagOf, simOf };
  }

  function percentile(sorted, q) {
    return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  }

  // 반환: sections = [{ start, end(틱), label, intensity(0~1) }],
  //       repeat[틱] = 같은 내용이 몇 틱 앞에 있는지(없으면 0)
  function analyze(grid) {
    const repeat = new Int32Array(grid.nTicks);
    const { n, D, F, energy } = beatFeatures(grid);
    if (n < 2 * MIN_SECTION) {
      return { sections: [{ start: 0, end: grid.nTicks, label: 'A', intensity: 0.5 }], repeat };
    }
    const cuts = [0].concat(boundaries(novelty(similarity(smooth(F, n, D, 4), n, D), n), n), [n]);
    const { lagOf, simOf } = repeats(similarity(smooth(F, n, D, 1), n, D), n);
    for (let b = 0; b < n; b++) repeat.fill(lagOf[b] * BEAT, b * BEAT, (b + 1) * BEAT);

    const sorted = Array.from(energy).sort((a, b) => a - b);
    const lo = percentile(sorted, 0.1), hi = percentile(sorted, 0.9);
    const secOfBeat = new Int16Array(n);
    const sections = [];
    let nextLabel = 0;
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a0 = cuts[i], a1 = cuts[i + 1];
      secOfBeat.fill(i, a0, a1);
      let e = 0;
      for (let b = a0; b < a1; b++) e += energy[b];
      e /= a1 - a0;

      // 이 구간의 박 과반이 같은 앞 구간을 가리키면 그 구간과 같은 라벨
      const votes = new Map();
      for (let b = a0; b < a1; b++) {
        if (!lagOf[b]) continue;
        const j = secOfBeat[b - lagOf[b]];
        if (j < i) votes.set(j, (votes.get(j) || 0) + 1);
      }
      let match = -1, top = (a1 - a0) / 2;
      for (const [j, v] of votes) if (v > top) { top = v; match = j; }

      sections.push({
        start: a0 * BEAT,
        end: i + 2 === cuts.length ? grid.nTicks : a1 * BEAT,
        label: match >= 0 ? sections[match].label : String.fromCharCode(65 + (nextLabel++ % 26)),
        intensity: Math.round(Math.max(0, Math.min(1, (e - lo) / (hi - lo || 1))) * 1000) / 1000,
      });
    }
    return { sections, repeat, simOf };
  }

  const api = { analyze };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RNNStructure = api;
})(typeof self !== 'undefined' ? self : this);
