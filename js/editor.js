// 채보 에디터. 게임 화면과 같은 방향(미래가 위)으로 곡을 훑으며 칸을 클릭해 노트를 넣고 뺀다.
(function (root) {
  'use strict';

  const KEY = (t, lane) => t * 8 + lane;
  const UNDO_LIMIT = 200;

  // el: { root, canvas, play, snap, rate, zoom, tick, record, seek, undo, redo, save, close, info }
  function createEditor(el) {
    const canvas = el.canvas;
    const g = canvas.getContext('2d');
    let e = null;

    // 툴바가 줄바꿈되면 캔버스 높이가 바뀌므로 매 프레임 확인한다
    function fit() {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (canvas.width === w && canvas.height === h) return;
      canvas.width = w;
      canvas.height = h;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function now() {
      if (!e.playing) return e.T;
      return Math.min(e.duration, e.playT0 + (e.ctx.currentTime - e.playCtx0) * e.rate);
    }

    function geometry() {
      const W = canvas.clientWidth, H = canvas.clientHeight;
      const laneW = Math.min(90, (W - 160) / e.lanes);
      return { W, H, laneW, x0: (W - laneW * e.lanes) / 2, judgeY: H - 80, zoom: Number(el.zoom.value) };
    }

    const timeOf = (t) => e.offset + t * e.tickSec;

    function notesArray() {
      return Array.from(e.set).sort((a, b) => a - b).map((k) => ({ t: Math.floor(k / 8), lane: k % 8 }));
    }

    function pushUndo() {
      e.undo.push(Array.from(e.set));
      if (e.undo.length > UNDO_LIMIT) e.undo.shift();
      e.redo.length = 0;
      e.dirty = true;
      e.touched = true;
    }

    function step(from, to) {
      if (!from.length) return;
      to.push(Array.from(e.set));
      e.set = new Set(from.pop());
      e.dirty = true;
      e.touched = true;
    }

    function scheduleTicks() {
      const gain = e.ctx.createGain();
      gain.gain.value = 0.15;
      gain.connect(e.ctx.destination);
      e.tickGain = gain;
      for (const k of e.set) {
        const time = timeOf(Math.floor(k / 8));
        if (time < e.playT0) continue;
        const at = e.playCtx0 + (time - e.playT0) / e.rate;
        const osc = e.ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.value = 1400;
        osc.connect(gain);
        osc.start(at);
        osc.stop(at + 0.025);
      }
    }

    function play() {
      if (e.T >= e.duration - 0.05) e.T = 0;
      e.rate = Number(el.rate.value);
      const src = e.ctx.createBufferSource();
      src.buffer = e.buffer;
      src.playbackRate.value = e.rate;
      src.connect(e.ctx.destination);
      e.playCtx0 = e.ctx.currentTime + 0.05;
      e.playT0 = e.T;
      src.start(e.playCtx0, e.T);
      src.onended = () => { if (e && e.source === src) pause(); };
      e.source = src;
      e.playing = true;
      if (el.tick.checked) scheduleTicks();
      el.play.textContent = '⏸ 정지';
    }

    function pause() {
      if (!e.playing) return;
      e.T = Math.max(0, now());
      e.playing = false;
      const src = e.source;
      e.source = null;
      try { src.stop(); } catch (err) { /* 이미 끝남 */ }
      if (e.tickGain) { e.tickGain.disconnect(); e.tickGain = null; }
      el.play.textContent = '▶ 재생';
    }

    function seek(t) {
      const was = e.playing;
      pause();
      e.T = Math.max(0, Math.min(e.duration, t));
      if (was) play();
    }

    function cellAt(x, y) {
      const { laneW, x0, judgeY, zoom } = geometry();
      const lane = Math.floor((x - x0) / laneW);
      if (lane < 0 || lane >= e.lanes) return null;
      const snap = Number(el.snap.value);
      const time = now() + (judgeY - y) / zoom;
      const t = Math.round((time - e.offset) / e.tickSec / snap) * snap;
      if (t < 0 || timeOf(t) > e.duration) return null;
      return { t, lane };
    }

    function toggle(cell) {
      pushUndo();
      const k = KEY(cell.t, cell.lane);
      if (!e.set.delete(k)) e.set.add(k);
    }

    async function save() {
      el.save.disabled = true;
      const ok = await e.opts.onSave(notesArray());
      if (!e) return;
      el.save.disabled = false;
      if (ok) e.dirty = false;
      e.message = { text: ok ? '저장했습니다' : '저장 실패 (서버 확인)', until: performance.now() + 2500 };
    }

    function close() {
      pause();
      const st = e;
      e = null;
      cancelAnimationFrame(st.raf);
      window.removeEventListener('keydown', onKeyDown);
      el.root.hidden = true;
      st.opts.onClose(Array.from(st.set).sort((a, b) => a - b).map((k) => ({ t: Math.floor(k / 8), lane: k % 8 })), st.touched, st.dirty);
    }

    function onKeyDown(ev) {
      if (!e) return;
      const ctrl = ev.ctrlKey || ev.metaKey;
      if (ev.code === 'Space' && !e.keys.includes('Space')) { ev.preventDefault(); e.playing ? pause() : play(); return; }
      if (ev.code === 'Enter') { ev.preventDefault(); e.playing ? pause() : play(); return; }
      if (ev.code === 'Escape') { close(); return; }
      if (ctrl && ev.code === 'KeyS') { ev.preventDefault(); save(); return; }
      if (ctrl && (ev.code === 'KeyY' || (ev.code === 'KeyZ' && ev.shiftKey))) { ev.preventDefault(); step(e.redo, e.undo); return; }
      if (ctrl && ev.code === 'KeyZ') { ev.preventDefault(); step(e.undo, e.redo); return; }
      if (ev.code === 'ArrowUp' || ev.code === 'ArrowDown') {
        ev.preventDefault();
        seek(now() + (ev.code === 'ArrowUp' ? 1 : -1) * e.tickSec * 4);
        return;
      }
      // 재생 중 레인 키를 치면 그 박자에 노트를 넣는다
      const lane = e.keys.indexOf(ev.code);
      if (lane >= 0 && !ctrl && e.playing && el.record.checked && !ev.repeat) {
        ev.preventDefault();
        const snap = Number(el.snap.value);
        const T = now() - (e.ctx.outputLatency || 0) - e.audioOffset;
        const t = Math.round((T - e.offset) / e.tickSec / snap) * snap;
        if (t >= 0 && !e.set.has(KEY(t, lane))) { pushUndo(); e.set.add(KEY(t, lane)); }
      }
    }

    function draw() {
      const { W, H, laneW, x0, judgeY, zoom } = geometry();
      const T = now();
      const yOf = (time) => judgeY - (time - T) * zoom;
      const tTop = T + judgeY / zoom, tBottom = T - (H - judgeY) / zoom;

      g.fillStyle = '#0d0f14';
      g.fillRect(0, 0, W, H);
      for (let l = 0; l < e.lanes; l++) {
        g.fillStyle = l % 2 ? '#151923' : '#12151d';
        g.fillRect(x0 + l * laneW, 0, laneW, H);
      }

      // 온셋 강도: 소리가 시작되는 지점이 레인 왼쪽에 막대로 보인다
      const f = e.feat;
      const f0 = Math.max(0, Math.floor((tBottom - f.t0) * f.frameRate));
      const f1 = Math.min(f.env.length - 1, Math.ceil((tTop - f.t0) * f.frameRate));
      g.fillStyle = '#3d7bff';
      for (let i = f0; i <= f1; i++) {
        const w = f.env[i] * 70;
        if (w > 1) g.fillRect(x0 - 8 - w, yOf(f.t0 + i / f.frameRate) - 1, w, 2);
      }

      // 곡 구조: 레인 오른쪽에 구간별 색 띠(굵을수록 센 구간)와 라벨
      const palette = ['#7fe3ff', '#ffb27f', '#9be37f', '#e39bff', '#e3d27f', '#ff7f9b'];
      g.font = '600 12px system-ui, sans-serif';
      g.textAlign = 'left';
      for (const sec of e.sections) {
        const yStart = yOf(timeOf(sec.start)), yEnd = yOf(timeOf(sec.end));
        if (yStart < 0 || yEnd > H) continue;
        g.fillStyle = palette[(sec.label.charCodeAt(0) - 65) % palette.length];
        g.fillRect(x0 + laneW * e.lanes + 34, yEnd, 4 + sec.intensity * 10, yStart - yEnd - 2);
        if (yStart <= H) g.fillText(sec.label, x0 + laneW * e.lanes + 54, yStart - 6);
      }

      const snap = Number(el.snap.value);
      const first =Math.max(0, Math.ceil((tBottom - e.offset) / e.tickSec / snap) * snap);
      g.font = '12px system-ui, sans-serif';
      g.textAlign = 'left';
      for (let t = first; timeOf(t) <= Math.min(tTop, e.duration); t += snap) {
        const y = yOf(timeOf(t));
        g.fillStyle = t % 16 === 0 ? '#59627a' : t % 4 === 0 ? '#343b4d' : '#1f2431';
        g.fillRect(x0, y, laneW * e.lanes, 1);
        if (t % 16 === 0) { g.fillStyle = '#6b7386'; g.fillText(String(t / 16 + 1), x0 + laneW * e.lanes + 8, y + 4); }
      }

      if (e.mouse && !e.playing) {
        const c = cellAt(e.mouse.x, e.mouse.y);
        if (c) {
          g.fillStyle = 'rgba(255,255,255,0.18)';
          g.fillRect(x0 + c.lane * laneW + 6, yOf(timeOf(c.t)) - 8, laneW - 12, 16);
        }
      }

      for (const k of e.set) {
        const t = Math.floor(k / 8), lane = k % 8;
        const y = yOf(timeOf(t));
        if (y < -10 || y > H + 10) continue;
        g.fillStyle = lane % 2 ? '#7fb2ff' : '#ffb27f';
        g.fillRect(x0 + lane * laneW + 6, y - 8, laneW - 12, 16);
      }

      g.fillStyle = '#e8ecf5';
      g.fillRect(x0 - 80, judgeY - 1, laneW * e.lanes + 160, 2);

      el.seek.value = String(Math.round((T / e.duration) * 1000));
      const ms = Math.round(T * 1000);
      let info = `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')} · 노트 ${e.set.size}개`;
      if (e.message && performance.now() < e.message.until) info += ` · ${e.message.text}`;
      else if (e.dirty) info += ' · 저장 안 됨';
      if (info !== e.lastInfo) { el.info.textContent = info; e.lastInfo = info; }
      el.undo.disabled = !e.undo.length;
      el.redo.disabled = !e.redo.length;
    }

    function frame() {
      if (!e) return;
      fit();
      draw();
      e.raf = requestAnimationFrame(frame);
    }

    // 툴바 조작 뒤 포커스가 남으면 Space/Enter가 버튼을 다시 눌러 버린다
    const blurTarget = (ev) => { if (ev.target !== canvas && ev.target.blur && ev.target.type !== 'range') ev.target.blur(); };
    el.root.addEventListener('click', blurTarget);
    el.root.addEventListener('change', blurTarget);

    el.play.onclick = () => { if (e) e.playing ? pause() : play(); };
    el.rate.onchange = () => { if (e && e.playing) seek(now()); };
    el.tick.onchange = () => { if (e && e.playing) seek(now()); };
    el.seek.oninput = () => { if (e) seek((Number(el.seek.value) / 1000) * e.duration); };
    el.undo.onclick = () => { if (e) step(e.undo, e.redo); };
    el.redo.onclick = () => { if (e) step(e.redo, e.undo); };
    el.save.onclick = () => { if (e) save(); };
    el.close.onclick = () => { if (e) close(); };
    canvas.addEventListener('mousemove', (ev) => { if (e) e.mouse = { x: ev.offsetX, y: ev.offsetY }; });
    canvas.addEventListener('mouseleave', () => { if (e) e.mouse = null; });
    canvas.addEventListener('mousedown', (ev) => {
      if (!e || ev.button !== 0) return;
      const c = cellAt(ev.offsetX, ev.offsetY);
      if (c) toggle(c);
    });
    canvas.addEventListener('wheel', (ev) => {
      if (!e) return;
      ev.preventDefault();
      seek(now() + (ev.deltaY < 0 ? 1 : -1) * e.tickSec * 4);
    }, { passive: false });

    function open(ctx, buffer, feat, chart, opts) {
      e = {
        ctx, buffer, feat, opts,
        lanes: chart.lanes,
        keys: root.RNNGame.KEYMAPS[chart.lanes],
        offset: chart.offset,
        tickSec: 60 / chart.bpm / chart.division,
        duration: buffer.duration,
        audioOffset: (opts.audioOffsetMs || 0) / 1000,
        sections: opts.sections || [],
        set: new Set(chart.notes.map((n) => KEY(n.t, n.lane))),
        undo: [], redo: [],
        T: 0, playing: false, source: null, playCtx0: 0, playT0: 0, rate: 1, tickGain: null,
        dirty: false, touched: false, mouse: null, message: null, lastInfo: '', raf: 0,
      };
      el.root.hidden = false;
      el.play.textContent = '▶ 재생';
      window.addEventListener('keydown', onKeyDown);
      e.raf = requestAnimationFrame(frame);
    }

    return { open };
  }

  root.RNNEditor = { createEditor };
})(self);
