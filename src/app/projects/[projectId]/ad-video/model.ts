export const stages = [
  { title: "참고 영상 분석", checks: { analysis_saved: "분석을 저장했습니다", take_points_confirmed: "참고할 요소를 확인했습니다" } },
  { title: "기획·씬 구성", checks: { concept_chosen: "컨셉을 선택했습니다", plan_saved: "씬 기획을 저장했습니다" } },
  { title: "출연자·제품", checks: { cast_confirmed: "출연자와 제품을 확인했습니다", files_recorded: "사용할 파일을 기록했습니다" } },
  { title: "씬 이미지", checks: { every_scene_has_image: "모든 씬의 이미지를 확인했습니다", scene_file_table: "씬별 파일을 연결했습니다", user_confirmed: "최종 이미지를 직접 확인했습니다" } },
  { title: "영상 클립", checks: { every_scene_has_clip: "모든 씬의 클립을 확인했습니다", user_confirmed: "최종 클립을 직접 확인했습니다" } },
  { title: "PPTX 제안서", checks: { design_confirmed: "제안서 디자인을 확인했습니다", pptx_created: "최종 PPTX를 확인했습니다" } },
] as const;

export const stateNames: Record<string, string> = {
  empty: "미작성", in_progress: "작성 중", awaiting_review: "승인 대기",
  approved: "승인 완료", skipped: "생략", stale: "재승인 필요", needs_attention: "연결 파일 확인 필요",
};

export const isComplete = (state: string | undefined) => state === "approved" || state === "skipped";
