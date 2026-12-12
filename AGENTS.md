<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## 이 저장소의 협업 규칙

- 공용 규칙 원본: `C:\nadaum\AGENTS.md`. 작업 점유판: `C:\nadaum\.agents\WORKBOARD.md`.
- CLI마다 `../marketing-office-wt/<cli>/` worktree와 `<cli>/*` 브랜치에서 작업한다. `main` 병합은 Codex 검수와 사용자 확인 후에 한다.
- `package.json`, lockfile, `supabase/`(마이그레이션·설정), `src/server/**`, `src/domain/**`, `src/features/**`, `tests/**`는 Claude Code 소유. `design/**`, `src/styles/tokens.css`는 AGY 소유.
- 구현 계획: `C:\nadaum\Plan\Claude-Implementation-Plan-20261113\개발계획.md`.
- 변경 전후 `npm run verify`(형식검사·린트·테스트)를 통과시킨다.

## 토큰 절약 5대 규칙 + 마케팅 디테일 보호 YAML

- **선택적 문서 로딩**: 시작 시 `docs/` 전체를 읽지 말고, 아래 표에서 필요한 문서만 `grep -n '^#'`로 목차 확인 후 해당 절만 연다.
  | 작업 | 필요한 문서 (해당 절만) |
  |---|---|
  | 개발 문서·승인 CLI | `docs/dev-management/README.md`, `docs/dev-management/common.md` |
  | 배포·Vercel·CI | `docs/deploy-actions.md` |
  | 운영·환경변수·백업 | `docs/production-setup.md`, `docs/operations.md` |
  | 의존성 오버라이드 | `docs/dependency-overrides.md` |
- **코드 구조 탐색**: 1,000+ 파일 탐색 전 로컬 Graphify AST 지도를 우선 참조한다.
- **프롬프트 캐시 보호**: 긴 대화 중간에 모델·추론 강도를 바꾸지 않는다. 진행 중인 후속 수정은 기존 세션을 재사용한다.
- **Ponytail 예외 보호**: `supabase/*.sql`, `zod` 스키마, 인증/RLS 보안 코드, **마케팅 카피·CTA·화면 노출 문구**, 한국어 사용자 보고에는 압축을 적용하지 않는다.
- **마케팅 보호 YAML 인계**: 에이전트 간 인계 시 긴 대화 복사 대신 아래 형식만 전달하며, 마케팅 디테일은 요약하지 않고 `detail_refs`와 `must_keep`에 원문 그대로 보존한다.
  ```yaml
  task_id:
  base_sha:
  owner:
  risk_level: L0 | L1 | L2
  allowed_paths: []
  protected_paths: []
  detail_refs: []     # 카피·시안·SEO 원본 경로 (요약 금지, 원문 직접 확인)
  must_keep: []       # 절대 유지할 디테일 (CTA 문구, 브랜드 톤, 메타/추적 태그 등)
  acceptance: []
  required_tests: []
  next_action: ""
  ```

## 타겟 우선 검증 & 리스크 기반 검수

- **작업 중 (빠른 루프)**: 매 수정마다 전체 `npm run verify`를 돌리지 않고 변경 파일만 타겟 실행한다.
  - `npx vitest run <변경된_테스트_파일>`
  - `npx tsc --noEmit`
- **PR 직전 (최종 관문)**: 커밋/제출 직전에만 전체 `npm run verify`(typecheck + lint + test)를 통과시킨다.
- **리스크 기반 검수**:
  - **L0 (검수 생략)**: 단순 오탈자·경미한 CSS/문서 수정 → 자동 검증 통과 후 완료.
  - **L1 (일반 검수)**: 일반 UI·기능·도메인 로직 → 기존 검수 1회.
  - **L2 (필수 정밀 검수)**: `supabase/` SQL 마이그레이션·RLS·인증/권한·결제·AI SDK(`@anthropic-ai/sdk`, `@google/genai`)·공유 설정 변경 → 전체 `npm run verify` + 정밀 검수 필수.
