import 'server-only'
import * as cheerio from 'cheerio'

/** 저장된 글을 관리자 화면에 그리기 전에 실행될 수 있는 것을 걷어낸다(AI·외부 글이 섞여 들어온다). */
export function safeHtml(html: string): string {
  const $ = cheerio.load(html, null, false)
  $('script, style, object, embed, form, link, meta, base, svg, math, template, noscript').remove()
  $('iframe').each((_, el) => {
    if (!/^https:\/\/www\.youtube(-nocookie)?\.com\/embed\//.test($(el).attr('src') ?? '')) $(el).remove()
  })
  $('*').each((_, el) => {
    if (el.type !== 'tag') return
    for (const name of Object.keys(el.attribs)) {
      const value = el.attribs[name].replace(/[\u0000-\u0020]/g, '').toLowerCase()
      const url = ['href', 'src', 'action', 'formaction', 'xlink:href'].includes(name)
      const scheme = /^([a-z][a-z0-9+.-]*):/.exec(value)?.[1]
      const ok = !scheme || ['http', 'https', 'mailto'].includes(scheme) || (name === 'src' && /^data:image\/(png|jpe?g|webp|gif);/.test(value))
      if (name.startsWith('on') || name === 'srcdoc' || (url && !ok)) $(el).removeAttr(name)
    }
  })
  return $.html()
}
