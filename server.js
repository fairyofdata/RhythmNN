// RhythmNN 로컬 서버: 정적 파일 제공 + data/ 폴더에 학습용 데이터 저장
//   data/songs/<songId>/grid-<bpm>-<첫 박 ms>.json  틱 단위 특징 시퀀스(멜·크로마·타악/화성 온셋)와 곡 구조
//   data/charts/<songId>/<난이도>-<레인>k.json   에디터로 저장한 수정본
//   data/plays.jsonl                            플레이 기록 (한 줄에 한 판)
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const DATA = path.join(ROOT, 'data');
const PORT = Number(process.env.PORT) || 8765;
const MAX_BODY = 8 * 1024 * 1024;
const DIFFICULTIES = ['easy', 'normal', 'hard'];
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

const validSong = (id) => typeof id === 'string' && /^[0-9a-f]{8,32}$/.test(id);

function chartPath(q) {
  const id = q.get('song'), difficulty = q.get('difficulty'), lanes = q.get('lanes');
  if (!validSong(id) || !DIFFICULTIES.includes(difficulty) || !/^[4-7]$/.test(lanes)) return null;
  return path.join(DATA, 'charts', id, `${difficulty}-${lanes}k.json`);
}

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function writeFile(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj));
}

async function api(req, res, url) {
  const q = url.searchParams;
  const route = `${req.method} ${url.pathname}`;

  if (route === 'GET /api/chart') {
    const file = chartPath(q);
    if (!file) return send(res, 400, '{"error":"bad request"}');
    return send(res, 200, fs.existsSync(file) ? fs.readFileSync(file) : 'null');
  }
  if (route === 'PUT /api/chart') {
    const file = chartPath(q);
    if (!file) return send(res, 400, '{"error":"bad request"}');
    writeFile(file, await readJson(req));
    return send(res, 200, '{"ok":true}');
  }
  if (route === 'PUT /api/song') {
    const id = q.get('song'), bpm = Number(q.get('bpm')), offset = Number(q.get('offset'));
    if (!validSong(id) || !(bpm > 0) || !Number.isFinite(offset)) return send(res, 400, '{"error":"bad request"}');
    const body = await readJson(req);
    const file = path.join(DATA, 'songs', id, `grid-${bpm}-${Math.round(offset * 1000)}.json`);
    if (!fs.existsSync(file)) writeFile(file, body);
    return send(res, 200, '{"ok":true}');
  }
  if (route === 'POST /api/plays') {
    const body = await readJson(req);
    fs.mkdirSync(DATA, { recursive: true });
    fs.appendFileSync(path.join(DATA, 'plays.jsonl'), JSON.stringify(body) + '\n');
    return send(res, 200, '{"ok":true}');
  }
  return send(res, 404, '{"error":"not found"}');
}

function serveStatic(req, res, url) {
  const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT + path.sep) || rel.split('/').some((p) => p.startsWith('.'))) return send(res, 403, 'forbidden', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'not found', 'text/plain');
    send(res, 200, data, MIME[path.extname(file)] || 'application/octet-stream');
  });
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    api(req, res, url).catch((e) => send(res, 400, JSON.stringify({ error: e.message })));
  } else if (req.method === 'GET') {
    serveStatic(req, res, url);
  } else {
    send(res, 405, 'method not allowed', 'text/plain');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`RhythmNN: http://localhost:${PORT}`));
