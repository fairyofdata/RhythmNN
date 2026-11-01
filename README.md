# RhythmNN

가지고 있는 음악 파일을 분석해 채보를 만들고 키보드로 플레이하는 리듬게임입니다.
외부 채보 데이터 없이, 규칙 기반 생성기로 시작해 플레이 기록과 직접 수정한 채보를 학습 데이터로 쌓는 것을 목표로 합니다.

## 실행

Node.js만 있으면 됩니다(추가 패키지 없음).

```bash
node server.js
```

브라우저에서 http://localhost:8765 를 열고 음악 파일을 끌어다 놓습니다.

- 플레이: 4레인 `D F J K` (5~7레인 선택 가능), `Esc` 종료
- 채보 수정: 칸 클릭으로 노트 추가/삭제, `Enter` 재생, `Ctrl+S` 저장

## 구성

| 파일 | 역할 |
|---|---|
| `js/analyzer.js` | 오디오 → 온셋 강도, 멜 스펙트럼, 크로마, 타악/화성 온셋, BPM·첫 박 추정, 틱 격자 특징 |
| `js/structure.js` | 틱 격자 특징 → 구간 경계, 반복, 구간 세기 |
| `js/generator.js` | 특징과 구조 → 채보 (규칙 기반) |
| `js/game.js` | 플레이 화면과 판정 |
| `js/editor.js` | 채보 에디터 |
| `server.js` | 정적 파일 제공, `data/` 저장 |

## 데이터

`data/` 폴더에 쌓이며 저장소에는 올리지 않습니다.

- `data/songs/<songId>/grid-<bpm>-<첫 박 ms>.json`: 채보와 16분음표 틱 단위로 정렬된 특징 시퀀스(멜 40, 크로마 12, 타악/화성 온셋, 음량)와 곡 구조
- `data/charts/<songId>/<난이도>-<레인>k.json`: 에디터로 수정한 채보와, 수정 전 자동 생성 결과
- `data/plays.jsonl`: 한 줄에 한 판. 노트별 타이밍 오차(ms), 미스, 노트 없는 곳을 친 입력

`songId`는 파일 내용의 해시이며, 같은 파일·난이도·레인 수면 항상 같은 채보가 생성됩니다.

## 학습 환경

```bash
py -3.14 -m venv .venv
.venv\Scripts\python -m pip install -r ml\requirements.txt
.venv\Scripts\python ml\check_env.py
```

## 의사결정 기록

주요 결정과 이유는 [docs/adr](docs/adr/README.md)에 있습니다.
