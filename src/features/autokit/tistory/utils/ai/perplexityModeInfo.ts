// 2026-12-06 Master msg_8ef14fec92ed: 이 앱의 기본(저장값 "sonar") 수집은 공식 Agent API(/v1/agent)로 바뀌었다.
// 직접 고치지 않고, 이 앱 화면에서 보이는 기본 항목 이름·비용 안내만 여기서 덮어쓴다. 저장 mode 식별자 "sonar"는 기존 회원 설정 호환을 위해 그대로 둔다.
import { PERPLEXITY_MODE_INFO as SHARED_MODE_INFO, type PerplexityMode } from '@/features/autokit/tistory/utils/ai/perplexityModels'

export const PERPLEXITY_MODE_INFO: Record<PerplexityMode, { label: string; cost: string }> = {
  ...SHARED_MODE_INFO,
  sonar: {
    label: '기본 방식(Perplexity Agent API · fast)',
    cost: '관리자 공용 Perplexity 키로 Agent API를 수집 1번에 1회 부릅니다(답변 길이 상한 2,000토큰, 자동 재시도 없음). 요금은 Perplexity 가격표(모델 토큰과 요청에서 쓰인 도구 사용량)를 따르며 예전 Sonar 방식과 다를 수 있습니다. 정리 단계는 관리자 공용 정리 AI 키 요금입니다.',
  },
}
