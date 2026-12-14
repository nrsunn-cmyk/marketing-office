// 2026-11-23 (CC-BLOG-01): 참고 자료를 읽지 못했을 때 회원에게 보여 줄 안내.
// 붙여넣기를 아직 쓰지 않았으면 「원문 붙여넣기」 칸으로 바로 갈지 묻는다(확인 = 이 화면에 남기).

import { READ_FAIL_HEAD, READ_FAIL_PASTE_HINT, READ_FAIL_REGEN_COST, readFailList } from './readFailCopy'

export type SourceWarningNotice = { message: string; offerPaste: boolean }

// 2026-11-24: 문장은 공용 기준 read-fail-copy(./readFailCopy.ts)에서 가져온다 — 회원에게 보이는 글자는 그대로.
export function sourceWarningNotice(warnings: unknown, pasteUsed: boolean): SourceWarningNotice | null {
  const list = readFailList(warnings)
  if (list.length === 0) return null
  const head = `글은 만들었지만 ${READ_FAIL_HEAD}\n\n${list.join('\n')}`
  if (pasteUsed) return { message: head, offerPaste: false }
  return {
    offerPaste: true,
    message:
      `${head}\n\n` +
      `${READ_FAIL_PASTE_HINT}\n` +
      `확인을 누르면 이 화면에 남아 붙여넣기 칸으로 이동합니다. 방금 만든 글은 보관함에 그대로 있고, ${READ_FAIL_REGEN_COST}\n` +
      '취소를 누르면 방금 만든 글로 이동합니다.',
  }
}
