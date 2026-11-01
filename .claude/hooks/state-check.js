// Stop 훅: state.md를 마지막으로 고친 뒤에 다른 파일이 바뀌었으면 한 번 멈춰 갱신을 요구한다(ADR-0009).
// 의존성 없음. git 작업 트리에서 바뀐 파일(추적·미추적, .gitignore 제외)의 수정 시각을 state.md와 비교한다.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const STATE = 'state.md';

let input = {};
try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch {}
if (input.stop_hook_active) process.exit(0); // 이미 한 번 막았으면 통과시켜 무한 반복을 막는다

let status;
try {
  status = execFileSync('git', ['status', '--porcelain', '-uall', '-z'], { cwd: root, encoding: 'utf8' });
} catch { process.exit(0); }

const mtime = p => { try { return fs.statSync(path.join(root, p)).mtimeMs; } catch { return 0; } };
const stateTime = mtime(STATE);

const entries = status.split('\0').filter(Boolean);
const changed = [];
for (let i = 0; i < entries.length; i++) {
  const code = entries[i].slice(0, 2);
  const file = entries[i].slice(3);
  if (code[0] === 'R' || code[0] === 'C') i++; // 이름 바꾸기는 원래 이름이 다음 항목으로 온다
  if (file === STATE) continue;
  if (mtime(file) > stateTime) changed.push(file);
}
if (!changed.length) process.exit(0);

const list = changed.slice(0, 10).join(', ') + (changed.length > 10 ? ` 외 ${changed.length - 10}개` : '');
process.stdout.write(JSON.stringify({
  decision: 'block',
  reason: `state.md를 마지막으로 갱신한 뒤 바뀐 파일이 있습니다: ${list}. ` +
    `작업 상황이 달라졌다면 /state 절차대로 state.md를 갱신하세요. 바뀐 내용이 상태와 무관하면(오타 수정 등) 그대로 마쳐도 됩니다.`,
}));
