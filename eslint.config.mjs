import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // 외부 키트에서 그대로 옮긴 화면(AUTOKIT-RESTORE-01): 원본 작성 습관만 허용하고 나머지 규칙은 같이 적용한다
  {
    files: ["src/features/autokit/**", "src/app/admin/autokit/**"],
    rules: { "react-hooks/set-state-in-effect": "off", "react-hooks/use-memo": "off", "react-hooks/immutability": "off", "react/no-unescaped-entities": "off", "@typescript-eslint/no-explicit-any": "off", "@typescript-eslint/no-unused-vars": "off" },
  },
  // 티스토리 크롬 확장 원본은 Node 시험에서도 읽히도록 require 를 쓴다(브라우저에서는 전역 객체를 먼저 쓴다)
  { files: ["src/features/autokit/tistory/extension/**"], rules: { "@typescript-eslint/no-require-imports": "off" } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
