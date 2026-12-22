import { ROUTINE_PROGRAMS } from '../../routines/programs'

/**
 * Rewrites a colloquial question into the catalogue's own words before retrieval: 「第一下托天要不要憋气」 finds nothing
 * useful, 「八段锦 两手托天理三焦 呼吸」 does. Only programmes, chapters and topics the catalogue has are added; when
 * nothing is recognised the question is searched as it is.
 */

/** Chapter name → how people say it. Names must exist in the catalogue (unit test). */
export const SPOKEN_CHAPTERS: ReadonlyArray<readonly [name: string, spoken: RegExp]> = [
  ['两手托天理三焦', /托天/u], ['左右开弓似射雕', /开弓|射雕/u], ['调理脾胃须单举', /单举|脾胃/u], ['五劳七伤往后瞧', /往后瞧|往后看|五劳七伤/u],
  ['摇头摆尾去心火', /摇头摆尾/u], ['两手攀足固肾腰', /攀足|摸脚|够脚|[摸够]到脚|[摸够]不[着到]脚/u], ['攒拳怒目增气力', /攒拳|怒目|冲拳/u], ['背后七颠百病消', /七颠|颠脚|踮脚/u],
  ['左右野马分鬃', /野马|分鬃/u], ['白鹤亮翅', /白鹤/u], ['搂膝拗步', /搂膝|拗步/u], ['手挥琵琶', /琵琶/u], ['云手', /云手/u], ['高探马', /探马/u], ['双峰贯耳', /双峰|贯耳/u],
  ['左右穿梭', /穿梭/u], ['转身搬拦捶', /搬拦捶/u],
  ['鹿奔', /鹿.{0,4}(跑|奔)/u], ['猿提', /猿提|猴子提/u], ['猿摘', /猿摘|猴子摘/u], ['鸟飞', /鸟飞|鸟.{0,6}(抬|提|单)(一条|一只)?腿|鸟.{0,4}站/u],
  ['倒拽九牛尾势', /九牛|拽牛/u], ['九鬼拔马刀势', /九鬼|拔马刀/u], ['三盘落地势', /三盘/u], ['青龙探爪势', /青龙|探爪/u], ['卧虎扑食势', /卧虎|扑食/u], ['摘星换斗势', /摘星|换斗/u], ['打躬势', /打躬/u], ['掉尾势', /掉尾/u],
]

const PROGRAMMES: ReadonlyArray<readonly [string, RegExp]> = [['八段锦', /八段锦/u], ['太极拳', /太极/u], ['五禽戏', /五禽/u], ['易筋经', /易筋/u], ['热身', /热身|压腿|拉伸|拉筋|开练前/u]]

const TOPICS: ReadonlyArray<readonly [RegExp, string]> = [
  [/呼吸|吸气|呼气|憋.{0,2}气|屏.{0,2}气|喘气|换气/u, '呼吸'], [/蹲|架势|架子|马步|高低|越低/u, '马步 屈膝 下蹲'], [/绷|紧|用力|使劲|放松|松/u, '用力 放松'],
  [/错|不对|对吗|对不对|毛病|问题/u, '常见问题 纠正'], [/要领|怎么做|怎么练|标准|做法/u, '动作要求 要领'], [/动物|哪五|五种/u, '五戏 组成'],
  [/压腿|拉伸|拉筋|弹/u, '拉伸 疼 弹振'], [/崴|扭|预防|避免.{0,4}伤/u, '预防 扭伤'], [/扶|站不稳|站不住|晃|平衡/u, '站不稳 平衡 扶稳'],
  [/没睡|才睡|困|累|疲/u, '疲劳 困'], [/少练|漏练|补|停练|没练/u, '漏练 停练 恢复'], [/酒店|宿舍|楼下|地方小|吵/u, '小空间 安静'],
]

const PROGRAMME_OF: ReadonlyMap<string, string> = new Map(ROUTINE_PROGRAMS.flatMap((program) => program.chapters.map((chapter) => [chapter.name, program.title] as const)))

export interface SpokenQuery { query: string; programmes: string[] }

export function spokenQuery(question: string): SpokenQuery {
  const chapters = SPOKEN_CHAPTERS.filter(([, spoken]) => spoken.test(question)).map(([name]) => name)
  const programmes = [...new Set([...PROGRAMMES.filter(([, spoken]) => spoken.test(question)).map(([name]) => name), ...chapters.flatMap((name) => PROGRAMME_OF.get(name) ?? [])])]
  const topics = TOPICS.filter(([pattern]) => pattern.test(question)).map(([, words]) => words)
  const words = [...programmes, ...chapters, ...topics]
  return { query: words.length ? `${words.join(' ')} ${question}` : question, programmes }
}
