import { ProjectProvider } from "@/features/autokit/insta/cardnews/components/studio/ProjectProvider";

// 카드뉴스 스튜디오(2026-10-20 cardnews-studio에서 병합). 로그인·권한은 앱 관리자 화면과 API 마다 확인한다.
// AUTOKIT-CARDNEWS-01: 원본은 배포판(독립 모드)에서 대시보드로 돌려보냈지만, 앱에는 카드뉴스 표가 있어 그대로 연다.
// 글꼴: 원본은 @fontsource 패키지(나눔명조·나눔손글씨 펜·블랙한산스)를 넣었으나 앱 의존성에 없어 같은 공개 글꼴(OFL)을 Google Fonts 에서 불러온다(이름 같음).
const GOOGLE_FONTS = "https://fonts.googleapis.com/css2?family=Black+Han+Sans&family=Nanum+Myeongjo:wght@400;700;800&family=Nanum+Pen+Script&display=swap";

export default function CardnewsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl">
      <link rel="stylesheet" href={GOOGLE_FONTS} precedence="default" />
      <ProjectProvider>{children}</ProjectProvider>
    </div>
  );
}
