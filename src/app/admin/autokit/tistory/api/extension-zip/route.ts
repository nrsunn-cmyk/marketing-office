import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { checkProgramAccessApi } from "@/features/autokit/shared/access";
import { zip } from "@/features/autokit/blog/zip"; // 블로그와 같은 압축기를 같이 쓴다
import { APP_VERSION } from "@/features/autokit/tistory/utils/version";
import { siteUrl, supabasePublicEnv } from "@/server/env";

/** 크롬 확장 내려받기: 원본 파일의 주소 자리에 이 사이트 주소를 넣어 묶는다. */
export async function GET() {
  const access = await checkProgramAccessApi();
  if (!access.allowed) return Response.json({ error: access.error }, { status: access.status });
  const root = path.join(process.cwd(), "src/features/autokit/tistory/extension");
  const names = (await readdir(root, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => path.relative(root, path.join(e.parentPath, e.name)).replaceAll("\\", "/"));
  const [, major, minor] = /^v(\d+)\.(\d+)$/.exec(APP_VERSION)!;
  const files = await Promise.all(
    names.map(async (name) => {
      const data = await readFile(path.join(root, name));
      if (name.endsWith(".png")) return { name, data };
      const text = data
        .toString("utf8")
        .replaceAll("__SITE_URL__", siteUrl())
        .replaceAll("__SUPABASE_URL__", supabasePublicEnv().url.replace(/\/$/, ""))
        .replaceAll("__VERSION_NAME__", APP_VERSION)
        .replaceAll("__VERSION__", `${Number(major)}.${Number(minor)}.0`);
      return { name, data: Buffer.from(text) };
    }),
  );
  return new Response(new Uint8Array(zip(files)), {
    headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="nadaum-tistory-extension-${APP_VERSION}.zip"`, "cache-control": "private, no-store" },
  });
}
