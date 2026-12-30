# 개발 도구 의존성 예외 고정

## 추가 기록 (2026-12-30, DEP-VULN-1230)

- 개발용 minimatch를 `^11.0.1` 범위 안에서 11.0.10 → 11.0.31로 올렸습니다(영향 11.0.0~11.0.24). lockfile만 바뀌었습니다.
- `cheerio` 1.2.0 아래의 권고 9건은 남아 있습니다. cheerio 1.2.0이 최신이고, 고친 하위 패키지는 모두 큰 버전이 다릅니다.
- **하위 패키지를 `overrides`로 올리지 마세요.** `npm audit`은 0건이 되지만 `cheerio-select` 2.1.0이 `css-select` 7.0.0에 없는 `_compileToken`을 찾다가 멈춰 `cheerio`를 불러올 수 없습니다. `npm audit fix --force`는 cheerio를 0.22.0으로 되돌리므로 쓰지 않습니다.
- cheerio 새 버전이 나오면 다시 확인합니다.

## 현재 상태 (2026-12-02, SEC-DEVDEP-FIX-01)

package.json에 `overrides`가 없습니다. 아래 2026-11-15 고정은 제거했습니다.

- 제거 이유: 고정 버전 minimatch 11.0.1에 새 권고 두 건이 나왔습니다(2026-12-01 공개). 고정이 오히려 취약 버전에 묶어 두는 상태가 됐습니다.
  - [GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw)(high, 긴 와일드카드 패턴 컴파일이 제곱 시간, 11.0.0~11.0.6, 수정 11.0.7)
  - [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)(moderate, `escape()` 오작동, 7.4.0~11.0.7, 수정 11.0.8)
- 상위 `typescript-eslint` 8.74.0(`@typescript-eslint/typescript-estree` 8.74.0)이 minimatch `^11.0.1`을 정식으로 요구합니다. 아래 「이후 관리」 조건을 채워 고정 없이 11.0.10이 설치됩니다.
- 같은 갱신에서 `cross-spawn`을 7.0.6에서 7.1.2로 올렸습니다(`eslint`의 `^7.0.6` 범위 안). 근거는 [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)(critical, Windows 배치 파일 실행 때 명령 주입, 7.0.0~7.0.6, 수정 7.1.0)입니다.
- 방법: `npm update typescript-eslint cross-spawn`. lockfile만 바뀌었고 직접 의존성 범위는 그대로입니다. 모두 개발 의존성이라 운영 패키지는 바뀌지 않습니다.
- 확인: `npm ci` 뒤 `npm audit` 0건, `npm run lint`, `tests/unit/parser-glob-compat.test.ts`(실제 파서의 allowDefaultProject 경로), 전체 verify 통과. `npm run build`는 컴파일까지 성공했고, Supabase 환경값이 없어 정적 페이지 생성(27/55)에서 멈췄다(빌드 완료는 환경값 있는 통합 빌드에서 확인).

## 이전 기록: TypeScript 파서의 minimatch (2026-11-15, 제거됨)

`@typescript-eslint/typescript-estree`가 사용하는 minimatch만 11.0.1로 고정했습니다. 상위 패키지 8.72.2의 기본 요구 범위가 ^10.2.2여서 package.json의 경로별 overrides가 필요했습니다. 다른 도구의 minimatch 3.x는 바꾸지 않았습니다.

근거: [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249). 권고의 영향 범위는 7.0.0 이상·11.0.1 미만이었고 수정 버전은 11.0.1이었습니다.

주요 버전을 넘기는 예외라 일반 lint만으로 판단하지 않았습니다. tests/unit/parser-glob-compat.test.ts에서 실제 파서의 allowDefaultProject 경로를 실행해 일반 파일·숨김 파일 허용과 하위 폴더 차단을 확인했습니다. 이 시험은 고정을 제거한 뒤에도 그대로 둡니다.

npm audit 0건은 실행 시점에 등록된 보안 권고 기준입니다. 모든 보안 문제가 없다는 뜻은 아닙니다.

## 이후 관리

- 새 권고가 나오면 먼저 상위 패키지를 허용 범위 안에서 올리는 방법(`npm update`)을 검토합니다.
- overrides는 상위가 수정 버전을 요구하지 않을 때만 경로를 좁혀 씁니다. 상위가 정식으로 요구하게 되면 제거합니다.
- 바꾼 뒤에는 npm ci·npm audit·파서 호환성 시험·전체 verify·빌드를 확인하고 병합합니다.
- 필요 없이 다른 패키지에 전역 override를 넓히지 않습니다.
