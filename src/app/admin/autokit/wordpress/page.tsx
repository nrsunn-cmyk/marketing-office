import { redirect } from "next/navigation";

// 원본 app/page.tsx: 로그인했으면 /dashboard(로그인은 앱이 맡는다)
export default function WordpressHome() {
  redirect("/admin/autokit/wordpress/dashboard");
}
