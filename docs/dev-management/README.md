# 개발 문서 관리 — 원본 위치 (DEV-DOCS-01)

관리자 메뉴의 「지침 관리」에서 프로젝트에 등록된 운영 지침을 읽는다. 관리자 전용 원문과 지침 색인은 권한이 제한된 작업본에서 관리한다.

## 화면

관리자 탭 「개발 문서 관리」 아래 일곱 메뉴가 있다.

| 메뉴 | 주소 |
|---|---|
| 한눈에 보기 | `/admin/dev-docs` |
| 개발 진행 중 | `/admin/dev-docs/in-progress` |
| 개발완료 | `/admin/dev-docs/done` |
| 개발승인 대기중 | `/admin/dev-docs/approvals` |
| 개발 예정 | `/admin/dev-docs/planned` |
| 관리자 실행요청 | `/admin/dev-docs/requests`(멤버·역할 관리 포함) |
| 지침 관리 | `/admin/dev-docs/guides` |

- 작업 상세는 `/admin/dev-docs/tasks/<작업 ID>`다.
- 프로젝트 멤버가 아니면 `/admin/dev-docs/setup`(최초 등록)으로 간다.

## 원본

| 무엇 | 원본(단일) | 읽는 곳 |
|---|---|---|
| 작업 상태·이력 | DB `app.dev_tasks`, `app.dev_task_events`(migration `20261129002000_dev_docs.sql`) | 관리자 화면, CLI `inbox`(읽기만) |
| 승인·실행 요청 | DB `app.dev_requests`, `app.dev_request_events` | `/admin/dev-docs/requests`, 작업 상세의 「연결된 요청」, CLI `inbox` |
| 지침 문서 | DB `app.dev_docs`의 현재 판과 `index.json`에 등록된 저장소 파일 | 관리자 화면에서 수정하고 CLI `sync`·`pull`로 저장소 파일과 맞춘다. |
| 프로젝트·멤버·역할 | DB `app.dev_projects`, `app.dev_project_members`(기존 로그인 계정 ↔ 역할), `app.dev_roles` | 모든 권한 판단 |

## 권한

- **관리자 화면:** 기존 관리자 권한(`app.assert_admin`)과 그 프로젝트 멤버십이 둘 다 있어야 한다.
  - 전역 관리자라도 멤버가 아닌 프로젝트는 NOT_FOUND다.
- **최초 등록:** 멤버가 0명인 프로젝트에만, 지금 로그인한 관리자를 master로 등록할 수 있다(`admin_dev_bootstrap_project`).
  - 이후 멤버는 master가 「멤버·역할」에서 가입한 계정 이메일로 넣는다.
  - 마지막 master는 뺄 수 없다.
- **역할 CLI:** 별도 토큰이 없다. 각 세션이 자기 기존 앱 계정으로 로그인하고, 서버의 멤버 역할만큼만 한다.

## 역할 CLI — `scripts/dev-docs-cli.mjs`

환경 변수는 아래와 같다. 비밀값은 명령 인자로 넘기지 않는다.

| 변수 | 내용 |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 앱과 같은 공개 연결값(`.env.local`) |
| `DEV_DOCS_EMAIL`, `DEV_DOCS_PASSWORD` | 그 세션의 기존 앱 계정 |
| `DEV_DOCS_PROJECT` | 프로젝트 ID(기본 `nadaum`) |

| 명령 | 할 일 | 역할 |
|---|---|---|
| `whoami` | 내 프로젝트·역할 | 멤버 |
| `inbox` | 내 역할의 작업(읽기만)과 나에게 온·내가 낸 미처리 요청 | 멤버(master는 전부) |
| `decide <REQ-ID> --action start\|done\|hold\|conflict\|reopen [--note] [--evidence] [--commit] [--sha] [--ranges JSON] [--version] [--idem]` | 요청 처리 결과 기록 | 대상 역할(master는 전부) |
| `sync [--index docs/dev-management/index.json]` | 색인의 지침을 DB로 올림 | master·backend |
| `pull [--dry] [--index docs/dev-management/index.json]` | 웹에서 수정한 지침을 색인의 로컬 파일에 반영 | 관리자이면서 master·backend |

- 승인·반려는 관리자 화면에서 처리한다. CLI에서 승인 요청·착수·검토 제출은 아래의 작업 승인 명령을 사용한다.
- 쓰기에는 멱등 키(`--idem`)와 판 번호(`--version`)를 보낸다.
  - `--idem`으로 같은 요청을 다시 보낼 때는 최초 요청의 `--version`도 사용한다. 같은 키를 같은 값으로 다시 보내면 처음 결과가 돌아온다.
  - 호출자나 값이 다르면 거절한다.

## CLI 작업 승인과 변경 파일 연결

프로젝트에 등록된 역할 계정은 같은 로그인 환경 변수로 승인 요청을 올리고 자기 역할에 온 결과를 받을 수 있다. 승인 버튼은 관리자 화면의 「개발승인 대기중」에 있다.

```powershell
node scripts/dev-approval-cli.mjs request EXAMPLE-HOME-01 --title "[예시] 첫 화면 제작" --scope "합성 프로젝트의 첫 화면 초안 작업"
node scripts/dev-approval-cli.mjs wait EXAMPLE-HOME-01 --seconds 300
node scripts/dev-approval-cli.mjs ack <요청-ID> --version <화면에서 반환된 판>
node scripts/dev-approval-cli.mjs start EXAMPLE-HOME-01
node scripts/dev-approval-cli.mjs submit EXAMPLE-HOME-01 --commit HEAD
```

`wait`를 실행한 담당 CLI는 관리자 결정이 저장되면 결과를 받는다. 다시 확인할 때는 기존 `dev-docs-cli.mjs inbox`도 쓸 수 있다. `ack`가 성공하면 관리 화면에서 수신 확인 시각이 표시된다. 담당 CLI는 승인된 작업에 착수하고 결과를 검수 대기로 올린다. `submit`과 `record-files`는 커밋에서 추가·수정·삭제된 저장소 상대 경로를 작업 이력에 남긴다. 비밀값 파일과 파일 본문은 전송하지 않는다.

## 색인 형식 — `index.json`

```json
{ "docs": [ { "path": "docs/dev-management/common.md", "layer": "common", "title": "공통 지침",
              "program": "", "role": "", "ownerRole": "master", "appliesTo": "모든 세션" } ] }
```

| 칸 | 규칙 |
|---|---|
| `path` | 승인된 뿌리 아래만(`..`·절대 경로·역슬래시 거절) |
| `layer` | `common`·`domain`·`program`·`role` |
| `ownerRole` | 담당 역할. 비면 「보강 필요」로 표시 |
| `appliesTo` | 적용 범위. 비면 「보강 필요」로 표시 |

## 지침 본문 수정과 파일 동기화

프로젝트에 등록된 관리자는 「지침 관리」에서 본문을 열고 수정한 후 저장한다. 편집 중에 다른 변경이 저장되면 최신 판을 확인하고 다시 편집한다.

관리자 권한이 있는 master·backend는 `node scripts/dev-docs-cli.mjs pull --dry`로 적용 예정 파일을 확인한 뒤, `--dry`를 빼고 실행한다. 파일에 마지막 동기화 내용이 남아 있을 때 최신 웹 편집본을 반영한다. `keep_local`이 나오면 웹과 파일 양쪽의 변경을 검토한다.

- **수정안:** 기준 판 해시를 저장한다. 이 시스템은 수정안을 원문에 자동으로 반영하지 않는다.
- **원문이 바뀌면:** `sync` 때 그 문서의 미처리 수정안에 「기준 판 이후 원문이 바뀜(옛 해시 → 새 해시)」 근거가 남는다.
- **충돌 확인:** 「원문과 충돌 확인」이 줄 단위로 비교한다. 겹치면 충돌 줄과 재개 조건을 기록하고, 담당이 최신 원문 기준으로 다시 작성한다.
- **반영 기록:** 담당이 저장소에서 고치고 커밋한 뒤 `sync`를 해야 한다. 기록하는 「새 해시」가 지금 동기화된 원문 판과 같아야 처리 완료로 남는다.
- 작업·요청 쓰기도 판 번호가 다르면 CONFLICT다. 나중에 쓴 쪽이 덮어쓰지 않는다.

## 그 밖

- 원문과 요청 본문은 글자 그대로만 보인다. URL·Markdown·HTML을 실행하거나 렌더하지 않는다.
- 비밀번호·인증 코드·API 키 모양이 있으면 저장하지 않는다.
- 관리자 직접 실행 요청은 기록만 한다. 승인 사실(판단 칸)과 실행 결과(실행 칸)를 따로 둔다.
- 운영 반영은 승인된 마이그레이션의 사전 점검과 DB 적용을 마친 뒤 앱을 배포한다.
