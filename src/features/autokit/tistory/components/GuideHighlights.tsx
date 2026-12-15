// 2026-11-01 블로그 정리: 사용법(/guide) 맨 위 「✨ 새로 생긴 기능」 카드(에이전트·SEO·키워드·티스토리·BLOG 공통 사본, 내용은 각 페이지가 넘김).
// 프로그램마다 CSS 체계가 달라 인라인 스타일만 쓰고, 색은 각 프로그램의 --brand가 있으면 따른다.
// 자동화 도구 다크 화면에만 쓰여 반투명 다크 바탕·밝은 글자로 둔다(AUTOKIT-CONTRAST-FIX-02).
export type GuideHighlight = { icon: string; title: string; desc: string; where: string };

export function GuideHighlights({ title = "✨ 새로 생긴 기능", items, tip, warn }: { title?: string; items: GuideHighlight[]; tip?: string; warn?: string }) {
  return (
    <section aria-label={title} style={{ margin: "0 0 28px", padding: 20, borderRadius: 16, border: "1px solid rgba(255, 255, 255, 0.14)", background: "rgba(255, 255, 255, 0.04)" }}>
      <h2 style={{ fontSize: 18, fontWeight: 800, margin: "0 0 14px", color: "#ffffff" }}>{title}</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
        {items.map((item) => (
          <div key={item.title} style={{ border: "1px solid rgba(255, 255, 255, 0.12)", borderTop: "3px solid var(--brand, #059669)", borderRadius: 12, padding: 14, background: "rgba(255, 255, 255, 0.05)" }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: "#ffffff" }}>{item.icon} {item.title}</div>
            <p style={{ margin: "6px 0 8px", fontSize: 13, lineHeight: 1.6, color: "#e2e8f0" }}>{item.desc}</p>
            <p style={{ margin: 0, fontSize: 12, color: "#a5b4c8" }}>📍 {item.where}</p>
          </div>
        ))}
      </div>
      {tip && <p style={{ margin: "14px 0 0", padding: "10px 12px", borderRadius: 10, background: "rgba(16, 185, 129, 0.14)", color: "#a7f3d0", fontSize: 13 }}>💡 {tip}</p>}
      {warn && <p style={{ margin: "8px 0 0", padding: "10px 12px", borderRadius: 10, background: "rgba(245, 158, 11, 0.14)", color: "#fde68a", fontSize: 13 }}>⚠️ {warn}</p>}
    </section>
  );
}
