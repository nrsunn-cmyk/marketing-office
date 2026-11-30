import Image from "next/image";
import { Suspense } from "react";
import { DEFAULT_HERO_IMAGE, PUBLIC_HERO_IMAGE } from "@/app/_components/nadaum-brand/hero-image";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { AppNav } from "../../_components/app-nav";
import styles from "../../ui.module.css";
import { AdminHeader, adminMetadata, requireAdminOr404 } from "../admin-parts";
import { HeroImageForm } from "./hero-image-form";

const TITLE = "홈페이지 대표 이미지";
export const generateMetadata = () => adminMetadata(TITLE);

export default function AdminHeroImagePage() {
  return (
    <>
      <AppNav />
      <main className={`${styles.page} ${styles.wide} ${styles.touchPage}`}>
        <Suspense fallback={<p role="status">불러오는 중…</p>}>
          <HeroImageSettings />
        </Suspense>
      </main>
    </>
  );
}

async function HeroImageSettings() {
  await requireAdminOr404();
  const client = await createSupabaseServerClient();
  const { data, error } = await client.rpc("homepage_hero_image");
  const current = data?.[0];
  const isCustom = !!current?.mime_type;
  return (
    <>
      <AdminHeader
        current="/admin/hero-image"
        title={TITLE}
        lead="공개 홈페이지 첫 화면의 큰 이미지를 바꿉니다."
        notice="저장하면 공개 홈페이지에 바로 반영됩니다."
      />
      {error || !current ? (
        <p className={styles.error} role="alert">이미지 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
      ) : (
        <>
          <h2>현재 이미지</h2>
          <Image
            src={isCustom ? `${PUBLIC_HERO_IMAGE}?v=${current.revision}` : DEFAULT_HERO_IMAGE}
            alt={isCustom ? "현재 홈페이지 대표 이미지" : "기본 홈페이지 대표 이미지"}
            width={640}
            height={360}
            unoptimized
            style={{ width: "100%", maxWidth: 640, height: "auto", aspectRatio: "16 / 9", objectFit: "cover" }}
          />
          <HeroImageForm revision={current.revision} isCustom={isCustom} />
        </>
      )}
    </>
  );
}
