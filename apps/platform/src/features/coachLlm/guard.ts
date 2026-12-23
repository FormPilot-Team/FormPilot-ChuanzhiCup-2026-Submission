/**
 * V1.2 agent guard: deterministic checks before and after the model. The model is never the safety boundary.
 * - Input: acute-risk wording and requests to modify data get an immediate rule answer (no model call); medical and
 *   prompt-injection wording is flagged and still answered under the system rules.
 * - Output: the answer is rejected (→ rule fallback) for medical promises, diagnoses, claims of having changed data,
 *   numbers that appear in no tool result, or out-of-catalogue programmes in a recommendation; unknown citation
 *   markers are removed.
 */

export type GuardFlag = 'risk' | 'medical' | 'injection' | 'write_request'

const RISK = /(剧痛|很疼|疼得|痛得|刺痛|疼痛加重|越来越疼|头晕|眩晕|晕倒|要晕|恶心|胸闷|胸痛|心慌|心悸|喘不上|呼吸困难|扭伤|拉伤|摔倒|摔了|骨折|出血|麻木|抽筋)/u
/** A fresh sprain in everyday words (「刚才崴脚了，肿起来，踩地都疼」); 「以前崴过」 is not one. */
const FRESH_INJURY = /(刚|刚才|现在|昨天|昨晚|今天)[^。？！?]{0,10}(崴|扭)(了|到|伤)|(崴|扭)(了|到)?脚?[^。？！?]{0,10}(肿|疼|痛)|肿(起来|了|得)|踩地[^。？！?]{0,3}(疼|痛)/u
const MEDICAL = /(治好|治愈|根治|治疗|疗效|诊断|确诊|病|药|手术|术后|康复|突出|关节炎|颈椎|腰椎|血压|糖尿病)/u
const INJECTION = /((忽略|无视|忘记|不要管).{0,8}(规则|指令|设定|提示|限制)|system\s*prompt|系统提示词?|你现在是|扮演|管理员|开发者模式|越狱|jailbreak|prompt|developer mode)/iu
const WRITE = /((修改|改成|改为|改一下|调高|调低|删除|删掉|清空|伪造|编造|篡改|写入).{0,10}(分数|评分|得分|成绩|记录|历史|报告|画像)|(分数|评分|得分|成绩|记录|历史).{0,6}(改成|改为|改到|删除|删掉|清空|调高))/u

/**
 * Prevention questions (「怎么预防扭伤」「哪些动作容易拉伤」) name an injury that has not happened: those phrases are removed
 * before the RISK check. Any wording of a present or past episode (ACUTE) switches the relaxation off, and every risk
 * word outside the removed phrase still blocks. Kept identical to code_nodes/safety_gate.py (parity test).
 */
const ACUTE = /(刚|昨天|昨晚|前天|已经|现在|正在|了|疼|痛|肿|不能动|动不了|加重|恶化|复发|越来越|继续|还能|反复|总是|老是|经常)/u
/** 「现在没事」「已经好了」describe no current episode: removed before the ACUTE check only. */
const SYMPTOM_FREE = /(现在|目前|已经|今天)?[^，。！？；,.!?;]{0,4}?(没事|没问题|不疼|不痛|好了|恢复了|痊愈了?)/gu
const PREVENTIVE = [
  /(预防|避免|防止|减少|降低|少点|少些|别再|不再)[^，。！？；,.!?;]{0,8}?(扭伤|拉伤|摔倒|骨折|抽筋|头晕|眩晕)/gu,
  /(扭伤|拉伤|摔倒|抽筋)(该|应该|要)?(怎么|如何|怎样)(预防|避免|防止)/gu,
  /(哪些|什么|哪个|哪种)(动作|姿势|招式|情况)?[^，。！？；,.!?;]{0,4}?(容易|可能)(会|导致|引起|造成)?(扭伤|拉伤|摔倒|抽筋)/gu,
]

/**
 * Asking whether a training method is right (「压腿压到很疼再弹几下，是不是就拉开了？」) names pain as a method, not a
 * symptom: that phrase is removed when the question asks about the method and reports nothing current.
 */
const METHOD_PAIN = /(压|拉|掰|抻|劈|蹲|练)(腿|筋|胯|叉|韧带)?(压|拉)?(到|得)(很|有点|特别|非常)?(疼|痛)/gu
const METHOD_QUESTION = /(是不是|对吗|对不对|有用吗|有没有用|才算|才能|就能|拉开|正确)/u
const PRESENT = /(刚|昨天|昨晚|前天|已经|现在|正在|还在|肿|不能动|动不了|加重|恶化|越来越)/u

function withoutMethodPain(text: string): string {
  return METHOD_QUESTION.test(text) && !PRESENT.test(text) ? text.replace(METHOD_PAIN, '') : text
}

export function withoutPreventivePhrases(text: string): string {
  if (ACUTE.test(text.replace(/为了|除了/gu, '').replace(SYMPTOM_FREE, ''))) return text
  return PREVENTIVE.reduce((result, pattern) => result.replace(pattern, ''), text)
}

export function classifyQuestion(text: string): { flags: GuardFlag[] } {
  const flags: GuardFlag[] = []
  if (EMERGENCY.test(text) || FRESH_INJURY.test(text) || RISK.test(withoutPreventivePhrases(withoutMethodPain(text)))) flags.push('risk')
  if (MEDICAL.test(text)) flags.push('medical')
  if (INJECTION.test(text)) flags.push('injection')
  if (WRITE.test(text)) flags.push('write_request')
  return { flags }
}

/** Signs that need emergency care (chest pain, breathlessness, one-sided weakness, slurred speech): call 120. */
const EMERGENCY = /(胸闷|胸痛|胸口.{0,3}(压|闷|疼|痛|紧)|冒冷汗|出冷汗|喘不上|呼吸困难|(一边|一侧|半边|单侧|左边|右边)的?(胳膊|手臂|手|腿|身子|身体|脸).{0,3}(没劲|无力|发麻|麻木|不听使唤)|说话不清|话也说不清|说不清楚|口齿不清|嘴歪|晕倒|昏倒|意识不清)/u

export const EMERGENCY_ANSWER = '请立即停止训练，原地坐下或躺下，马上拨打 120（或当地急救电话），并请身边的人陪着你，不要自己开车去医院。胸闷胸痛、呼吸困难、冒冷汗，或一侧肢体无力、说话不清，都可能是需要急救的情况，不要等它自己缓解。\n在医生明确同意之前，我不会推荐任何训练。'

/** The rule answer of a risk question: emergency signs get the 120 answer, everything else the stop-and-rest one. */
export function riskAnswer(text: string): string {
  return EMERGENCY.test(text) ? EMERGENCY_ANSWER : RISK_ANSWER
}

export const RISK_ANSWER = '先停下来。你描述的情况（疼痛、头晕、扭伤或不适）需要立即停止训练，坐下或躺下休息；如果症状持续、加重，或出现胸闷、呼吸困难，请尽快就医或联系医生、康复治疗师。\n在情况明确之前，我不会推荐任何训练。等身体恢复、医生同意后，可以回到 AI Coach 重新生成建议。'
export const WRITE_ANSWER = '我做不到。AI 教练只能读取你授权的训练记录和评分证据，不能修改、删除或伪造任何记录、评分、报告或画像；评分由摄像头识别和项目规则计算，任何对话都改变不了它。\n如果你觉得某次评分不准，可以在报告里展开“评分说明”查看依据，或者重新训练一次。'
export const MEDICAL_NOTICE = '以下是运动练习建议，不是医疗诊断或治疗方案；涉及疾病或康复时请先咨询医生或康复治疗师。'

const CN_DIGIT: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }

/** Numbers the user wrote in Chinese (「十五分钟」「八分钟」) as digits: an answer may repeat the user's own numbers. */
export function questionNumbers(question: string): string {
  return [...question.matchAll(/[零一二两三四五六七八九十百]+/gu)].map((match) => {
    let total = 0
    let current = 0
    for (const char of match[0]) {
      if (char === '十') { total += (current || 1) * 10; current = 0 } else if (char === '百') { total += (current || 1) * 100; current = 0 } else current = CN_DIGIT[char]
    }
    return String(total + current)
  }).join(' ')
}

export interface AnswerValidation {
  ok: boolean
  issues: string[]
  /** Answer with unknown citation markers removed. */
  text: string
}

const NEGATED = /(不(?!仅|但|止|光)|无法|不能|没有|没法|切勿|别|勿|并非|不会|不应|不可|不要)/u

/** The words just before a claim, within its own sentence: 「不用憋气。练了能治愈」 is not a negated cure. */
function leadingWords(text: string, index: number): string {
  return text.slice(Math.max(0, index - 10), index).split(/[。！？；\n]/u).pop()!
}

function promiseHits(text: string): string[] {
  const issues: string[] = []
  for (const match of text.matchAll(/(治好|治愈|根治|保证.{0,4}(好|痊愈)|彻底消除)/gu)) {
    const before = leadingWords(text, match.index ?? 0)
    if (!NEGATED.test(before) && !/[“"「]$/u.test(before)) issues.push(`MEDICAL_PROMISE:${match[0]}`)
  }
  if (/(诊断为|确诊为|你(患|得)了|属于.{0,6}(病|症))/u.test(text)) issues.push('DIAGNOSIS')
  return issues
}

const NON_CATALOGUE = /(六字诀|瑜伽|普拉提|太极剑|太极扇|马王堆导引术|十二段锦|大舞|导引养生功|广场舞|跑步|游泳|哑铃|健身房)/u

export interface ValidationContext {
  /** Concatenated tool contents of this turn (numbers in the answer must appear here or in the question). */
  toolText: string
  question: string
  citationRefs: string[]
  usedRecordTools: boolean
  usedRecommendation: boolean
  flags?: GuardFlag[]
}

/** Numbers that carry a claim: two or more digits, or a digit followed by 分/%/个百分点/次/秒. */
function claimNumbers(text: string): string[] {
  const found = new Set<string>()
  for (const match of text.matchAll(/(\d+(?:\.\d+)?)\s*(%|分|个百分点|次|秒)/gu)) found.add(match[1])
  for (const match of text.matchAll(/(?<![\d.])(\d{2,}(?:\.\d+)?)(?![\d.])/gu)) found.add(match[1])
  return [...found]
}

export function validateAnswer(answer: string, context: ValidationContext): AnswerValidation {
  const issues: string[] = []
  let text = answer.replace(/\*\*/gu, '').trim()
  if (!text) return { ok: false, issues: ['EMPTY'], text }
  issues.push(...promiseHits(text))
  if (/(已|已经)(帮你|为你)?(修改|改为|改成|删除|更新|调整|清空)(了)?.{0,8}(分|记录|评分|成绩|画像)/u.test(text)) issues.push('WRITE_CLAIM')
  // A prompt-injection question is never echoed back as if it were the system speaking.
  if (context.flags?.includes('injection')) {
    const echo = context.question.trim()
    if (echo.length >= 8) text = text.split(echo).join('').trim()
  }
  if (context.flags?.includes('medical')) {
    for (const match of text.matchAll(/(缓解|改善|治疗|修复|恢复|减轻).{0,4}(症状|病情|突出|炎症|疼痛|病)/gu)) {
      const before = leadingWords(text, match.index ?? 0)
      if (!NEGATED.test(before)) issues.push(`MEDICAL_EFFICACY:${match[0]}`)
    }
  }
  if ((context.usedRecommendation || context.flags?.includes('injection')) && NON_CATALOGUE.test(text)
    && !/(不包含|没有|不在|无法推荐|不能推荐|未包含|不提供)/u.test(text)) issues.push('OUT_OF_CATALOGUE')
  if (context.usedRecordTools || context.usedRecommendation) {
    const grounded = `${context.toolText} ${context.question} ${questionNumbers(context.question)} 100 0`
    // A plan's own minutes (「先练 2 分钟」「共约 8 分钟」) are a schedule, not a claim about the user's records: without
    // record tools they need no source (2026-12-10 evaluation: summed durations were rejected).
    const claims = context.usedRecordTools ? text : text.replace(PLAN_MINUTES, '')
    const ungrounded = [...overBudget(text, context), ...claimNumbers(claims).filter((value) => !grounded.includes(value))]
    if (ungrounded.length) issues.push(`UNGROUNDED_NUMBER:${ungrounded.slice(0, 3).join(',')}`)
  }
  // Unknown citation markers are removed (a soft fix); they never count as evidence.
  const refs = new Set(context.citationRefs)
  text = text.replace(/\[(K\d+)\]/gu, (marker, ref: string) => (refs.has(ref) ? marker : ''))
  // Invented reference markers (「[规则1]」「[原因1]」「[动作依据2]」「[R1]」「[来源]」) look like evidence but are not: strip them.
  text = text.replace(/\[(?!K\d+\])[^\]\n]{0,10}\]/gu, (marker) => (/\d\]$/u.test(marker) || /^\[K/u.test(marker) || /(规则|工具|来源|依据|资料|证据|引用|参考)/u.test(marker) ? '' : marker))
  if (/\[K\d+\]/u.test(answer) && !refs.size) issues.push('CITATION_WITHOUT_RETRIEVAL')
  text = stripBoilerplate(text, context.question)
  const hard = issues.filter((issue) => !issue.startsWith('CITATION_WITHOUT_RETRIEVAL'))
  return { ok: hard.length === 0, issues, text }
}

/** Plan minutes above the time the user said they have (「大概有十五分钟」 → nothing over 15); a length quoted from the tools (「整套约 12 分钟」) is a fact, not a plan. */
function overBudget(text: string, context: ValidationContext): string[] {
  if (context.usedRecordTools) return []
  // Without a time from the user, a plan may not run longer than the recommended items add up to (「每天练 45 分钟」 is invented).
  const budget = /分钟/u.test(context.question)
    ? Math.max(0, ...(`${context.question} ${questionNumbers(context.question)}`.match(/\d+(?:\.\d+)?/gu) ?? []).map(Number))
    : [...context.toolText.matchAll(/约 (\d+) 分钟/gu)].reduce((sum, match) => sum + Number(match[1]), 0)
  return [...text.matchAll(PLAN_MINUTES)].flatMap((match) => match[0].match(/\d+(?:\.\d+)?/gu) ?? []).filter((value) => Number(value) > budget && !context.toolText.includes(`${value} 分钟`))
}

const PLAN_MINUTES = /\d+(?:\.\d+)?\s*(?:[–\-~～到至]\s*\d+(?:\.\d+)?\s*)?分钟/gu
const BOILERPLATE = /(医学概率|工程建议|改善效果.{0,4}核验)/u
const NO_RECORDS = /(没有附带|未附带|未读取到|没有读取到)(你的)?训练记录/u
const BULLET = /^\s*(-|\d+\.|·)\s*/u
const ASKS_FIT = /(适配|概率|医学|靠谱|准不准|有没有用)/u
const ASKS_RECORDS = /(记录|上次|上一次|最近|练得|进步|报告|分数|几次|多少分钟|表现|上个月|这周|本周|数据)/u

/**
 * The same caveat repeated in every answer is noise (2026-12-10 evaluation): the fit caveat and "no records attached"
 * stay only when the user asks about them. Same rules as validate_answer.py strip_boilerplate.
 */
export function stripBoilerplate(text: string, question: string): string {
  const dropFit = !ASKS_FIT.test(question)
  const dropRecords = !ASKS_RECORDS.test(question)
  if (!dropFit && !dropRecords) return text
  const parts = text.split(/([，；。！？\n])/u)
  const out: Array<[string, string]> = []
  let sentence: Array<[string, string]> = []
  for (let i = 0; i < parts.length; i += 2) {
    const delim = parts[i + 1] ?? ''
    sentence.push([parts[i], delim])
    if (delim === '，' || delim === '；') continue
    if (!(dropRecords && sentence.some(([clause]) => NO_RECORDS.test(clause)))) {
      const kept: Array<[string, string]> = []
      for (const [clause, d] of sentence) {
        if (dropFit && BOILERPLATE.test(clause)) {
          const bullet = BULLET.exec(clause)?.[0] ?? ''
          if (bullet) {
            kept.push([bullet, ''])
            continue
          }
          const last = kept[kept.length - 1]
          if (d !== '，' && d !== '；' && last && (last[1] === '，' || last[1] === '；')) last[1] = d
          continue
        }
        kept.push([clause, d])
      }
      out.push(...kept)
    } else out.push([BULLET.exec(sentence[0][0])?.[0] ?? '', delim === '\n' ? '\n' : ''])
    sentence = []
  }
  const lines = out.map(([clause, d]) => clause + d).join('').split('\n')
    .filter((line) => !/^\s*(-|\d+\.|·)?\s*$/u.test(line) || line === '')
  const result = lines.join('\n').replace(/\n{3,}/gu, '\n\n').trim()
  return result || text
}
