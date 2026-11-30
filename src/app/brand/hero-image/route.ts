import { createClient } from "@supabase/supabase-js";
import { connection } from "next/server";
import { DEFAULT_HERO_IMAGE, HERO_IMAGE_TYPES } from "@/app/_components/nadaum-brand/hero-image";
import { supabasePublicEnv } from "@/server/env";
import type { Database } from "@/server/supabase/database.types";

export async function GET(request: Request) {
  await connection();
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  try {
    const { url, publishableKey } = supabasePublicEnv();
    const client = createClient<Database>(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.rpc("homepage_hero_image", { p_include_body: true });
    const image = data?.[0];
    if (error) console.error("[homepage_hero_image]", error.code);
    if (image?.image_base64 && image.mime_type && HERO_IMAGE_TYPES.includes(image.mime_type)) {
      return new Response(Uint8Array.from(Buffer.from(image.image_base64, "base64")), {
        headers: { ...headers, "Content-Type": image.mime_type },
      });
    }
  } catch {
    console.error("[homepage_hero_image] 이미지 조회 실패");
  }

  return new Response(null, {
    status: 307,
    headers: { ...headers, Location: new URL(DEFAULT_HERO_IMAGE, request.url).href },
  });
}
