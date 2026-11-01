// 키보드 플레이어. 노트는 위에서 아래로 떨어지고 판정선에서 친다.
(function (root) {
  'use strict';

  const JUDGMENTS = [
    { name: 'PERFECT', window: 0.045, points: 100, color: '#7fe3ff' },
    { name: 'GOOD', window: 0.09, points: 60, color: '#9be37f' },
    { name: 'OK', window: 0.135, points: 30, color: '#e3d27f' },
  ];
  const MISS_WINDOW = 0.135;
  const LEAD_IN = 2;

  const KEYMAPS = {
    4: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
    5: ['KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK'],
    6: ['KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL'],
    7: ['KeyS', 'KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK', 'KeyL'],
  };
  const keyLabel = (code) => (code === 'Space' ? '␣' : code.replace('Key', ''));

  function createGame(canvas) {
    const g = canvas.getContext('2d');
    let s = null; // 진행 중인 플레이 상태

    function resize() {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function songTime() {
      return s.ctx.currentTime - s.startAt - (s.ctx.outputLatency || 0) - s.audioOffset;
    }

    function judge(note, error) {
      const abs = Math.abs(error);
      const j = JUDGMENTS.find((x) => abs <= x.window);
      note.done = true;
      note.err = error;
      s.counts[j.name]++;
      s.score += j.points;
      s.combo++;
      if (s.combo > s.maxCombo) s.maxCombo = s.combo;
      s.errors.push(error);
      s.flash = { text: j.name, color: j.color, at: performance.now() };
    }

    function miss(note) {
      note.missed = true;
      note.err = null;
      s.counts.MISS++;
      s.combo = 0;
      s.flash = { text: 'MISS', color: '#ff7f7f', at: performance.now() };
    }

    function press(lane) {
      const T = songTime();
      const q = s.byLane[lane];
      // 프레임 사이에 판정 범위를 지나간 노트는 여기서 먼저 미스 처리
      while (s.next[lane] < q.length && T - q[s.next[lane]].time > MISS_WINDOW) miss(q[s.next[lane]++]);
      const note = q[s.next[lane]];
      if (!note || note.time - T > MISS_WINDOW) {
        s.stray.push({ ms: Math.round(T * 1000), lane });
        return;
      }
      s.next[lane]++;
      judge(note, T - note.time);
    }

    function onKeyDown(e) {
      if (!s) return;
      if (e.code === 'Escape') { finish(true); return; }
      const lane = s.keys.indexOf(e.code);
      if (lane < 0) return;
      e.preventDefault();
      if (e.repeat) return;
      s.pressed[lane] = true;
      if (!s.autoplay) press(lane);
    }

    function onKeyUp(e) {
      if (!s) return;
      const lane = s.keys.indexOf(e.code);
      if (lane >= 0) s.pressed[lane] = false;
    }

    function update(T) {
      for (let lane = 0; lane < s.lanes; lane++) {
        const q = s.byLane[lane];
        while (s.next[lane] < q.length) {
          const note = q[s.next[lane]];
          if (s.autoplay && T >= note.time) { s.next[lane]++; judge(note, 0); s.lit[lane] = performance.now(); }
          else if (T - note.time > MISS_WINDOW) { s.next[lane]++; miss(note); }
          else break;
        }
      }
    }

    function draw(T) {
      const W = canvas.clientWidth, H = canvas.clientHeight;
      const laneW = Math.min(110, W / s.lanes);
      const x0 = (W - laneW * s.lanes) / 2;
      const judgeY = H - 120;
      const now = performance.now();
      const yOf = (time) => judgeY - (time - T) * s.speed;

      g.fillStyle = '#0d0f14';
      g.fillRect(0, 0, W, H);

      for (let l = 0; l < s.lanes; l++) {
        const lit = s.pressed[l] || now - s.lit[l] < 80;
        g.fillStyle = lit ? '#232a3a' : l % 2 ? '#151923' : '#12151d';
        g.fillRect(x0 + l * laneW, 0, laneW, H);
      }

      // 박 선
      const beatSec = 60 / s.chart.bpm;
      g.fillStyle = '#262c3a';
      const firstBeat = Math.ceil((T - 0.3 - s.chart.offset) / beatSec);
      for (let b = firstBeat; ; b++) {
        const y = yOf(s.chart.offset + b * beatSec);
        if (y < 0) break;
        g.fillRect(x0, y, laneW * s.lanes, 1);
      }

      g.fillStyle = '#e8ecf5';
      g.fillRect(x0, judgeY - 2, laneW * s.lanes, 4);

      while (s.head < s.notes.length && s.notes[s.head].time < T - 1) s.head++;
      const horizon = T + judgeY / s.speed + 0.1;
      for (let i = s.head; i < s.notes.length && s.notes[i].time < horizon; i++) {
        const n = s.notes[i];
        if (n.done) continue;
        g.fillStyle = n.missed ? '#4a4f5c' : n.lane % 2 ? '#7fb2ff' : '#ffb27f';
        g.fillRect(x0 + n.lane * laneW + 6, yOf(n.time) - 9, laneW - 12, 18);
      }

      g.textAlign = 'center';
      g.font = '600 18px system-ui, sans-serif';
      for (let l = 0; l < s.lanes; l++) {
        g.fillStyle = s.pressed[l] ? '#ffffff' : '#6b7386';
        g.fillText(keyLabel(s.keys[l]), x0 + (l + 0.5) * laneW, judgeY + 44);
      }

      if (s.flash && now - s.flash.at < 400) {
        g.globalAlpha = 1 - (now - s.flash.at) / 400;
        g.fillStyle = s.flash.color;
        g.font = '700 28px system-ui, sans-serif';
        g.fillText(s.flash.text, W / 2, judgeY - 150);
        g.globalAlpha = 1;
      }
      if (s.combo > 1) {
        g.fillStyle = '#e8ecf5';
        g.font = '700 44px system-ui, sans-serif';
        g.fillText(String(s.combo), W / 2, judgeY - 190);
      }

      g.textAlign = 'left';
      g.fillStyle = '#e8ecf5';
      g.font = '600 20px system-ui, sans-serif';
      g.fillText(String(s.score), 20, 34);
      g.fillStyle = '#6b7386';
      g.font = '13px system-ui, sans-serif';
      g.fillText(`${s.chart.title} · ${s.chart.difficulty} · Esc 종료`, 20, 56);
      g.fillStyle = '#3d7bff';
      g.fillRect(0, 0, W * Math.max(0, Math.min(1, T / s.chart.duration)), 3);
    }

    function frame() {
      if (!s) return;
      const T = songTime();
      update(T);
      draw(T);
      if (T > s.endTime) finish(false);
      else s.raf = requestAnimationFrame(frame);
    }

    function finish(aborted) {
      const endTime = songTime();
      const st = s;
      s = null;
      cancelAnimationFrame(st.raf);
      try { st.source.stop(); } catch (e) { /* 이미 끝남 */ }
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', resize);
      const total = st.notes.length;
      const meanError = st.errors.length ? st.errors.reduce((a, b) => a + b, 0) / st.errors.length : 0;
      st.onEnd({
        aborted,
        score: st.score,
        maxCombo: st.maxCombo,
        counts: st.counts,
        total,
        accuracy: total ? st.score / (total * 100) : 0,
        meanErrorMs: meanError * 1000,
        // 노트별 결과: err는 타이밍 오차(ms, +는 늦음), null은 미스, 없으면 도달 전 종료
        log: {
          endTime: Math.round(endTime * 1000) / 1000,
          notes: st.notes.map((n) => (n.err === undefined ? { t: n.t, lane: n.lane }
            : { t: n.t, lane: n.lane, err: n.err === null ? null : Math.round(n.err * 10000) / 10 })),
          stray: st.stray,
        },
      });
    }

    function start(ctx, buffer, chart, opts) {
      if (s) finish(true);
      const tickSec = 60 / chart.bpm / chart.division;
      const notes = chart.notes
        .map((n) => ({ t: n.t, time: chart.offset + n.t * tickSec, lane: n.lane, done: false, missed: false }))
        .sort((a, b) => a.time - b.time);
      const byLane = [];
      for (let l = 0; l < chart.lanes; l++) byLane.push(notes.filter((n) => n.lane === l));

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      const startAt = ctx.currentTime + LEAD_IN;
      source.start(startAt);

      s = {
        ctx, chart, source, startAt, notes, byLane,
        lanes: chart.lanes,
        keys: KEYMAPS[chart.lanes],
        next: new Array(chart.lanes).fill(0),
        pressed: new Array(chart.lanes).fill(false),
        lit: new Array(chart.lanes).fill(0),
        head: 0,
        speed: opts.speed,
        audioOffset: (opts.audioOffsetMs || 0) / 1000,
        autoplay: !!opts.autoplay,
        endTime: Math.min(chart.duration, (notes.length ? notes[notes.length - 1].time : 0) + 2),
        score: 0, combo: 0, maxCombo: 0,
        counts: { PERFECT: 0, GOOD: 0, OK: 0, MISS: 0 },
        errors: [],
        stray: [], // 노트가 없는 곳을 친 입력
        flash: null,
        onEnd: opts.onEnd,
        raf: 0,
      };
      resize();
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('resize', resize);
      s.raf = requestAnimationFrame(frame);
    }

    return { start, stop: () => { if (s) finish(true); } };
  }

  root.RNNGame = { createGame, KEYMAPS, keyLabel };
})(self);
