# 0012. 공개 레포 기준으로 — state.md는 git 밖, 위생 검사 CI, 3개 언어 README

- 상태: 채택 (2026-12-03)
- 대체: ADR-0009의 「state.md를 커밋하고 CLAUDE.md가 가져온다」, 「`.claude/launch.json`을 커밋한다」 부분.

## 맥락

2026-12-03에 레포를 공개로 바꿨다(ADR-0011). 그 전까지는 비공개 기준이어서 작업 상황 파일 `state.md`와 `.claude/launch.json`을 커밋했고, `CLAUDE.md`가 `@state.md`를 가져왔다.

공개 레포에서는 이 둘이 어색하다. state.md는 이 PC의 작업 메모(다음 작업, 보류, 사용자 답 대기)라서 공개 화면에 올라갈 문서가 아니고, `.claude/`는 로컬 도구 설정이다. 다른 공개 레포는 이미 이 둘을 git 밖에 두고, 공용 위생 검사(`fairyofdata/Concordia`의 `hygiene.yml`)가 루트 `state.md`·`CLAUDE.local.md`·`.claude/`·`_private/`의 추적과 추적 파일 속 홈 절대경로를 오류로 잡는다. README도 공개 레포는 한국어 원본에 영어·일본어판을 함께 둔다.

## 결정

1. **state.md는 git 밖**: `state.md`와 `.claude/launch.json`을 추적에서 뺀다(`git rm --cached`, 로컬 파일은 그대로). `.gitignore`에 `/state.md`, `CLAUDE.local.md`, `.claude/`를 넣는다. `@state.md`는 git 밖 `CLAUDE.local.md`가 가져오고, `CLAUDE.md` 세션 규칙은 공개 레포용 문안을 쓴다.
2. **CI는 위생 검사만**: `.github/workflows/hygiene.yml`이 `fairyofdata/Concordia/.github/workflows/hygiene.yml@v1`을 부른다. 테스트 스위트가 없으므로 테스트 작업은 넣지 않는다. 테스트가 생기면 같은 저장소의 `python-tests.yml@v1`을 더한다.
3. **3개 언어 README**: `README_KR.md`가 원본, `README.md`(영어)·`README_JP.md`(일본어)는 번역이다. 세 파일 머리에 원본과 동기화 날짜를 적은 주석을 둔다. 결정 기록(`docs/adr/`)은 한국어로만 쓴다.

git 역사는 재작성하지 않는다. 과거 커밋에는 state.md와 launch.json이 남는다. ADR-0011 때 개인적인 내용은 이미 `_private/`로 옮겼으므로 남은 역사에 숨길 것은 없다고 보았다.

## 결과

- 공개 화면에 작업 메모가 보이지 않는다. 대신 state.md는 이 PC에만 있어 이력이 남지 않고, 다른 PC에서는 이어 받을 수 없다(ADR-0009의 「커밋되므로 이력이 남는다」를 포기).
- `.claude/launch.json`(로컬 미리보기 서버 설정)도 이 PC에만 있다. 새 클론에서는 `node server.js`로 직접 실행한다.
- push마다 위생 검사가 돈다. 추적 파일에 홈 절대경로가 들어가거나 state.md를 실수로 다시 추적하면 CI가 빨갛게 된다.
- README를 고칠 때마다 세 벌을 고쳐야 한다. 원본은 한국어판이고 번역판의 머리 주석 날짜로 뒤처짐을 알 수 있다.
