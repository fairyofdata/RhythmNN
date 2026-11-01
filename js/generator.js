// 특징 → 채보. 학습 데이터 없이 동작하는 규칙 기반 생성기.
// 채보 형식: 노트는 { t: 16분음표 틱, lane } 의 탭 노트.
(function (root) {
  'use strict';

  const prefixSum = (typeof require !== 'undefined' && typeof module !== 'undefined')
    ? require('./analyzer.js').prefixSum
    : root.RNNAnalyzer.prefixSum;

  const DIVISION = 4; // 한 박당 틱 수

  // nps: 초당 목표 노트 수, step: 허용 격자(틱), jack: 같은 레인 최소 간격(틱)
  const DIFFICULTIES = {
    easy:   { nps: 1.6, step: 2, jack: 4, chord: 0 },
    normal: { nps: 3.0, step: 2, jack: 4, chord: 0.08 },
    hard:   { nps: 5.0, step: 1, jack: 2, chord: 0.15 },
  };

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 구간 세기에 따라 따라갈 소리를 바꾼다: 조용한 구간은 화성(멜로디) 쪽, 센 구간은 타악 쪽
  function mixEnvelope(feat, grid, sections, secOf) {
    const { perc, harm, frameRate, t0 } = feat;
    const tickSec = 60 / grid.bpm / DIVISION;
    const mix = new Float32Array(perc.length);
    for (let f = 0; f < mix.length; f++) {
      const tick = Math.round((t0 + f / frameRate - grid.offset) / tickSec);
      const I = sections[secOf[Math.max(0, Math.min(grid.nTicks - 1, tick))]].intensity;
      mix[f] = (0.5 + 0.5 * I) * perc[f] + (1 - 0.4 * I) * harm[f];
    }
    return mix;
  }

  // 격자 위치마다 근처 온셋 피크를 찾아 후보로 만든다
  function candidates(feat, grid, sections, secOf, cfg) {
    const { centroid, frameRate, t0 } = feat;
    const { bpm, offset, nTicks } = grid;
    const env = mixEnvelope(feat, grid, sections, secOf);
    const n = env.length;
    const tickSec = 60 / bpm / DIVISION;
    const half = Math.max(1, Math.min(4, Math.floor((tickSec * cfg.step * frameRate) / 2)));
    const p = prefixSum(env);
    const globalMean = p[n] / n;
    const localW = Math.round(frameRate * 2);
    const out = [];

    for (let tick = 0; tick < nTicks; tick += cfg.step) {
      const f = Math.round((offset + tick * tickSec - t0) * frameRate);
      if (f < 1 || f >= n - 1) continue;
      let fp = f;
      for (let i = Math.max(1, f - half); i <= Math.min(n - 2, f + half); i++) if (env[i] > env[fp]) fp = i;
      if (env[fp] < env[fp - 1] || env[fp] < env[fp + 1]) continue;

      const a = Math.max(0, fp - localW), b = Math.min(n, fp + localW + 1);
      const localMean = (p[b] - p[a]) / (b - a);
      const beatWeight = tick % 4 === 0 ? 1.3 : tick % 2 === 0 ? 1.1 : 1;
      // 센 구간일수록 노트가 많이 뽑히도록 점수를 올린다
      const density = 0.8 + 0.5 * sections[secOf[tick]].intensity;
      const score = (env[fp] / (0.5 * localMean + 0.5 * globalMean + 1e-9)) * beatWeight * density;
      if (score > 1.2) out.push({ tick, score, strength: env[fp], pitch: centroid[fp], frame: fp });
    }
    return out;
  }

  // 최근 노트들 사이에서의 음역 순위 → 목표 레인 (낮은 음은 왼쪽, 높은 음은 오른쪽)
  function targetLane(pitch, recent, lanes, rng) {
    if (recent.length < 4) return Math.floor(rng() * lanes);
    let below = 0, equal = 0;
    for (const q of recent) { if (q < pitch) below++; else if (q === pitch) equal++; }
    const frac = (below + 0.5 * equal) / recent.length;
    return Math.min(lanes - 1, Math.floor(frac * lanes));
  }

  // grid: RNNAnalyzer.grid(), structure: RNNStructure.analyze()
  function generate(feat, grid, structure, opts) {
    const { sections, repeat } = structure;
    const cfg = DIFFICULTIES[opts.difficulty] || DIFFICULTIES.normal;
    const lanes = opts.lanes || 4;
    const { bpm, offset } = grid;
    const secOf = new Int16Array(Math.max(1, grid.nTicks));
    sections.forEach((sec, i) => secOf.fill(i, sec.start, sec.end));
    // 시드는 파일 내용 해시(songId) 기반: 같은 곡·난이도·레인 수면 항상 같은 채보
    const rng = mulberry32(hash(`${opts.songId || opts.title}|${opts.difficulty}|${lanes}`));

    let picked = candidates(feat, grid, sections, secOf, cfg);
    const maxNotes = Math.round(cfg.nps * feat.duration);
    if (picked.length > maxNotes) {
      picked.sort((a, b) => b.score - a.score);
      picked.length = maxNotes;
    }
    picked.sort((a, b) => a.tick - b.tick);

    let chordThreshold = Infinity;
    if (cfg.chord > 0 && picked.length) {
      const s = picked.map((c) => c.strength).sort((a, b) => b - a);
      chordThreshold = s[Math.min(s.length - 1, Math.floor(s.length * cfg.chord))];
    }

    const notes = [];
    const lastTick = new Array(lanes).fill(-Infinity);
    const recent = [];
    let prevLane = -1;
    const placed = new Map(); // 틱 → 그 틱에 놓은 레인들 (반복 구간에서 재사용)

    const free = (lane, tick) => tick - lastTick[lane] >= cfg.jack;

    for (let i = 0; i < picked.length; i++) {
      const c = picked[i];
      const target = targetLane(c.pitch, recent, lanes, rng);
      recent.push(c.pitch);
      if (recent.length > 24) recent.shift();

      // 반복 구간이면 처음 나왔을 때의 레인 배치를 그대로 쓴다
      const shift = repeat[c.tick];
      const ref = shift ? placed.get(c.tick - shift) : undefined;
      let here;
      if (ref && ref.every((l) => free(l, c.tick))) {
        here = ref;
      } else {
        // 목표 레인에서 가까운 순으로, 연타 제약을 만족하는 레인을 고른다
        const order = [];
        for (let l = 0; l < lanes; l++) order.push(l);
        order.sort((x, y) => Math.abs(x - target) - Math.abs(y - target) || rng() - 0.5);
        let lane = order.find((l) => free(l, c.tick) && l !== prevLane);
        if (lane === undefined) lane = order.find((l) => free(l, c.tick));
        if (lane === undefined) continue;
        here = [lane];

        // 강한 정박에는 반대쪽 손에 동시치기 추가
        if (c.strength >= chordThreshold && c.tick % 4 === 0) {
          let other = lanes - 1 - lane;
          if (other === lane) other = lane + (rng() < 0.5 ? -1 : 1);
          if (free(other, c.tick)) here.push(other);
        }
      }

      for (const lane of here) {
        notes.push({ t: c.tick, lane });
        lastTick[lane] = c.tick;
      }
      placed.set(c.tick, here);
      prevLane = here[0];
    }

    return {
      format: 'rhythmnn-chart',
      version: 1,
      songId: opts.songId,
      title: opts.title,
      source: 'generated',
      difficulty: opts.difficulty,
      lanes,
      bpm,
      offset: Math.round(offset * 10000) / 10000,
      division: DIVISION,
      duration: Math.round(feat.duration * 1000) / 1000,
      sections,
      notes,
    };
  }

  const api = { generate, DIFFICULTIES, DIVISION };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RNNGenerator = api;
})(typeof self !== 'undefined' ? self : this);
