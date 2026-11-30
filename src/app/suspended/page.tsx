import type { Metadata } from "next";
import styles from "../ui.module.css";

export const metadata: Metadata = { title: "이용이 정지된 계정", robots: { index: false, follow: false } };

/**
 * ADM-B2 이용 정지 안내. 관리자가 이 계정의 이용을 멈췄을 때 업무실 대신 이 화면을 보여 준다.
 * 데이터는 지우지 않았다(주인님 결정: 보관). 정지 여부를 다시 묻지 않는 고정 화면이라 정지가 아닌 계정이 와도 안내만 보인다.
 */
export default function SuspendedPage() {
  return (
    <main className={styles.page}>
      <h1 className={styles.title}>이용이 정지된 계정입니다</h1>
      <p>관리자가 이 계정의 이용을 잠시 멈췄습니다. 업무실 자료는 지우지 않고 그대로 보관하고 있습니다.</p>
      <p className={styles.muted}>다시 이용하려면 관리자에게 문의해 주세요. 다른 계정으로 로그인하려면 먼저 로그아웃해 주세요.</p>
      <form action="/auth/signout" method="post">
        <button type="submit" className={styles.secondaryButton}>
          로그아웃
        </button>
      </form>
    </main>
  );
}
