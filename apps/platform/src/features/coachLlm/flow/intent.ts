import { linkEntities } from '../retrieval'
import { spokenQuery } from './spokenQuery'
import type { FlowBranch } from './protocol'

/**
 * Which branch answers the question. Clear wording is decided here at no cost; `null` means the wording is ambiguous and
 * the service asks the model for one word.
 */
const RECORD = /(上一次|上次|上回|最近(一次|两次|几次)?|这次|刚才那次|这周|本周|上周|这个月|上个月|一共|总共).{0,14}(练得|表现|得分|评分|分数|怎么样|咋样|如何|几次|多少(次|分钟)|多久|进步|退步|变化|问题)|(有没有|哪个.{0,6}|哪里)(进步|退步|变好)|(报告|总分|分数|得分|评分).{0,10}(低|高|怎么|为什么|不对|搞错)|训练记录|训练报告|这份报告/u
const PLAN = /练什么|练啥|练哪|推荐|适合.{0,6}(练|我|功法|游戏|动作)|该练|先练|下一步|计划|安排|方案|从哪(儿|里)?开始|怎么开始|(还|能)要?练吗|要不要练|接着练|补回来|补练|一次补|(只剩|只有|大概有|时长)[^，。？！]{0,5}(分钟|小时|钟头)|(想|要)换|练.{0,3}合适|练稳/u
const HOW = /要领|要求|要点|注意|错误|纠正|怎么做|如何做|做法|标准|依据|来源|呼吸|吸气|憋气|喘气|什么意思|是什么|是哪|检查|识别|姿势|手型|步型|马步|蹲|绷|用力|压腿|拉伸|热身|扶着|够不着|预防|扭伤|长高|真的假的|对吗|是不是|怎么玩|咋玩|如何玩|玩法|怎么操作|有(哪些|什么|啥)[^，。？！]{0,8}游戏|游戏[^，。？！]{0,4}有(哪些|什么|啥)/u
/** 「节奏同行是练哪里的」「八段锦练什么的」 ask about the thing named; 「练什么」 alone asks for a plan. */
const ABOUT = /(练|锻炼|活动)到?(哪里|哪儿|哪些部位|哪个部位|什么部位|什么|啥)的(?=[？?，。！!\s呀啊呢]|$)|练到(哪|什么)/u

export function flowIntent(question: string): FlowBranch | null {
  const linked = linkEntities(spokenQuery(question).query)
  const named = linked.topics.size > 0 || linked.subjects.size > 0
  if (RECORD.test(question)) return 'record'
  if (named && ABOUT.test(question)) return 'knowledge'
  const plan = PLAN.test(question)
  const how = HOW.test(question)
  if (plan && !how) return 'plan'
  if (how && !plan) return 'knowledge'
  // Both: a named movement asks about the movement, otherwise the user wants a plan.
  if (plan && how) return linked.subjects.size ? 'knowledge' : 'plan'
  return named ? 'knowledge' : null
}
