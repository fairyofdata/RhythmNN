# 아키텍처 결정 기록 (ADR)

주요 의사결정과 그 이유를 남긴다. 작업을 시작하기 전에 이 목록을 먼저 읽는다. 작성 규칙은 [ADR-0001](0001-record-decisions.md).

| 번호 | 결정 | 상태 | 날짜 |
|---|---|---|---|
| [0001](0001-record-decisions.md) | 주요 의사결정을 ADR로 기록한다 | 채택 | 2026-11-01 |
| [0002](0002-no-external-chart-corpus.md) | 외부 채보 말뭉치 없이 학습한다 | 채택 | 2026-10-10 |
| [0003](0003-runtime-architecture.md) | 브라우저 앱 + 의존성 없는 로컬 Node 서버, 데이터는 디스크에 | 채택 | 2026-10-10 |
| [0004](0004-chart-format.md) | 채보 형식 — 16분음표 틱 격자, 탭 노트, 키보드 | 채택 | 2026-10-10 |
| [0005](0005-song-identity-reproducibility.md) | 곡 식별은 파일 내용 해시, 생성은 결정적으로 | 채택 | 2026-10-10 |
| [0006](0006-tick-aligned-features.md) | 학습 데이터는 채보와 틱 단위로 정렬된 특징 시퀀스로 저장한다 | 채택 | 2026-10-11 |
| [0007](0007-structure-analysis.md) | 곡 구조는 자기유사도 행렬로 추정하고, 생성기에 반영한다 | 채택 | 2026-10-11 |
| [0008](0008-pytorch-environment.md) | 학습 환경 — 프로젝트 내 venv, Python 3.14, PyTorch CUDA 13.0 | 채택 | 2026-11-01 |
| [0009](0009-session-state-file.md) | 세션 간 작업 상황은 state.md로 넘기고, CLAUDE.md와 Stop 훅으로 유지한다 | 채택 | 2026-11-24 |
| [0010](0010-harness-plugin.md) | 갱신 스킬과 Stop 훅을 레포 사본에서 사용자 범위 플러그인으로 옮긴다 | 채택 | 2026-11-24 |
| [0011](0011-public-repo-mit.md) | 레포를 MIT 라이선스로 공개한다 | 채택 | 2026-12-03 |
| [0012](0012-public-repo-harness.md) | 공개 레포 기준으로 — state.md는 git 밖, 위생 검사 CI, 3개 언어 README | 채택 | 2026-12-03 |
