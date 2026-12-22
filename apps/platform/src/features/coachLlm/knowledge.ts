import { exerciseRegistry } from '../exercises/registry'
import type { ExerciseId } from '../exercises/types'
import { ISLAND_HOW_TO_PLAY } from '../island/howToPlay'
import { ISLAND_GAMES } from '../island/session'
import { ROUTINE_PROGRAMS } from '../routines/programs'
import { chapterDisplayName, formatClock } from '../routines/scope'
import type { RoutineId } from '../routines/types'
import { CRITERIA } from '../scoring/criteria'
import { SCORING_SOURCES, findScoringSource } from '../scoring/sources'
import type { EvaluationCriterion, ScoringSource, SourceVerification } from '../scoring/types'

/**
 * FormPilot knowledge base for the V1.2 agent (RAG). Every chunk is generated from the product's own registries at
 * runtime, so the text, the numbers and the citations are exactly what the scoring code and the course pages use:
 * - Scoring v2 criteria: paraphrased movement requirements bound to a registered source, the deduction reason, the
 *   correction cue, what the camera can and cannot check, and limitations;
 * - the scoring source registry itself (title, publisher, verification status, what it is used for);
 * - course chapters (cue and length) and warm-up exercise guidance;
 * - how each island game is played, condensed from the game's own instructions;
 * - the product's safety rules, and a few everyday exercise-safety entries paraphrased from two public health pages.
 * Nothing is scraped, invented or written by a model. Sources still PENDING verification are labelled as such.
 */

export type KnowledgeTopic = RoutineId | 'warmup' | 'games' | 'general'

export interface KnowledgeCitation {
  /** Registered source id, or a FormPilot-internal source key. */
  sourceId: string
  label: string
  organization: string | null
  verification: SourceVerification | 'FORMPILOT_RULE'
  url: string | null
}

export interface KnowledgeChunk {
  id: string
  kind: 'criterion' | 'chapter' | 'routine' | 'exercise' | 'game' | 'source' | 'safety'
  topic: KnowledgeTopic
  /** Chapter id (routines), exercise id (warm-up) or game id (island); null for general chunks. */
  subject: string | null
  title: string
  text: string
  /** Extra retrieval terms: display names, labels, aliases. Not shown as content. */
  keywords: string[]
  citations: KnowledgeCitation[]
}

export const VERIFICATION_LABEL: Readonly<Record<KnowledgeCitation['verification'], string>> = Object.freeze({
  VERIFIED_FULL_TEXT: '已核对原文',
  VERIFIED_METADATA: '已核对发布信息，未读全文',
  SECONDARY_ONLY: '仅二手来源',
  PENDING: '来源待核实',
  FORMPILOT_RULE: 'FormPilot 产品规则',
})

const RULE_CITATIONS = {
  course: { sourceId: 'formpilot-course-catalogue', label: 'FormPilot 课程目录（章节时间与要领据标准示范视频字幕整理）', organization: 'FormPilot', verification: 'FORMPILOT_RULE', url: null },
  warmup: { sourceId: 'formpilot-warmup-rules', label: 'FormPilot 热身动作识别规则（exercise-rules-v1.0）', organization: 'FormPilot', verification: 'FORMPILOT_RULE', url: null },
  games: { sourceId: 'formpilot-island-guide', label: 'FormPilot 海岛游戏说明（按各游戏自带的操作说明整理）', organization: 'FormPilot', verification: 'FORMPILOT_RULE', url: null },
  safety: { sourceId: 'formpilot-safety', label: 'FormPilot 训练安全提示', organization: 'FormPilot', verification: 'FORMPILOT_RULE', url: null },
  scoring: { sourceId: 'formpilot-scoring-v2', label: 'FormPilot 评分说明（scoring-v2.1，阈值为工程标定，非官方数值）', organization: 'FormPilot', verification: 'FORMPILOT_RULE', url: null },
} as const satisfies Record<string, KnowledgeCitation>

/** General exercise guidance read on the publishers' own pages on 2026-12-22 and paraphrased (GUIDE_TEXTS). */
const GUIDE_CITATIONS = {
  aha: { sourceId: 'aha-warm-up-cool-down', label: 'Warm Up, Cool Down', organization: 'American Heart Association', verification: 'VERIFIED_FULL_TEXT', url: 'https://www.heart.org/en/healthy-living/fitness/fitness-basics/warm-up-cool-down' },
  aaos: { sourceId: 'aaos-sprains-strains', label: 'Sprains, Strains, and Other Soft-Tissue Injuries', organization: 'American Academy of Orthopaedic Surgeons', verification: 'VERIFIED_FULL_TEXT', url: 'https://www.orthoinfo.org/en/diseases--conditions/sprains-strains-and-other-soft-tissue-injuries/' },
} as const satisfies Record<string, KnowledgeCitation>

function citationOf(source: ScoringSource): KnowledgeCitation {
  return { sourceId: source.id, label: source.title, organization: source.organization, verification: source.verification, url: source.url }
}

const OBSERVABILITY_TEXT = { OBSERVABLE: '摄像头可直接观察', PROXY: '摄像头只能间接估计', NOT_OBSERVABLE: '摄像头无法观察' } as const
const ROLE_TEXT = { SCORED: '计入动作规范分', ADVISORY: '只作提醒，不计分', REFERENCE_ONLY: '仅作动作要求参考，不测量' } as const

function subjectName(criterion: EvaluationCriterion): { topic: KnowledgeTopic; name: string; keywords: string[] } {
  if (criterion.mode === 'warm-up') {
    const definition = exerciseRegistry.get(criterion.exercise as ExerciseId)
    const name = definition?.displayName ?? criterion.exercise
    return { topic: 'warmup', name: `热身 · ${name}`, keywords: [name, '热身'] }
  }
  const program = ROUTINE_PROGRAMS.find((item) => item.id === criterion.mode)!
  if (criterion.exercise === '*') return { topic: program.id, name: `${program.title} · 全套`, keywords: [program.title] }
  const chapter = program.chapters.find((item) => item.id === criterion.exercise)
  const label = chapter ? chapterDisplayName(chapter) : criterion.exercise
  return { topic: program.id, name: `${program.title} · ${label}`, keywords: [program.title, ...(chapter ? [chapter.label, chapter.name] : [])] }
}

function criterionChunk(criterion: EvaluationCriterion): KnowledgeChunk {
  const subject = subjectName(criterion)
  const lines = [`动作要求：${criterion.requirement}`]
  if (criterion.observable !== 'NOT_OBSERVABLE') {
    lines.push(`常见问题：${criterion.feedback.issue}`, `纠正提示：${criterion.feedback.cue}`)
    lines.push(`摄像头检查：${criterion.description}（${OBSERVABILITY_TEXT[criterion.observable]}；${ROLE_TEXT[criterion.scoring]}）`)
  } else {
    lines.push(`摄像头无法检查这一项（${criterion.description}），需要自己体会或请教练观察。`)
  }
  if (criterion.limitations.length) lines.push(`识别局限：${criterion.limitations.join('；')}`)
  const primary = findScoringSource(criterion.sourceId)
  const extra = criterion.additionalSourceIds.map(findScoringSource).filter((item): item is ScoringSource => !!item)
  return {
    id: `crit:${criterion.id}`,
    kind: 'criterion',
    topic: subject.topic,
    subject: criterion.mode === 'warm-up' ? criterion.exercise : criterion.exercise === '*' ? null : criterion.exercise,
    title: `${subject.name} · ${criterion.name}`,
    text: lines.join('\n'),
    keywords: [...subject.keywords, criterion.name, criterion.phase ?? ''].filter(Boolean),
    citations: [...(primary ? [citationOf(primary)] : []), ...extra.map(citationOf)],
  }
}

function routineChunks(): KnowledgeChunk[] {
  const chunks: KnowledgeChunk[] = []
  for (const program of ROUTINE_PROGRAMS) {
    chunks.push({
      id: `routine:${program.id}`,
      kind: 'routine',
      topic: program.id,
      subject: null,
      title: `${program.title} · 课程概况`,
      text: `${program.description}\n全套时长 ${formatClock(program.video.durationSeconds)}，共 ${program.chapters.length} 段：${program.chapters.map(chapterDisplayName).join('、')}。`,
      keywords: [program.title, program.subtitle, '有哪些', '章节', '组成'],
      citations: [RULE_CITATIONS.course],
    })
    for (const chapter of program.chapters) {
      chunks.push({
        id: `chapter:${program.id}:${chapter.id}`,
        kind: 'chapter',
        topic: program.id,
        subject: chapter.id,
        title: `${program.title} · ${chapterDisplayName(chapter)}`,
        text: `要领：${chapter.cue}\n本段在标准示范视频中约 ${formatClock(chapter.endSeconds - chapter.startSeconds)}。`,
        keywords: [program.title, chapter.label, chapter.name],
        citations: [RULE_CITATIONS.course],
      })
    }
  }
  return chunks
}

function exerciseChunks(): KnowledgeChunk[] {
  return [...exerciseRegistry.values()].map((definition) => {
    const p = definition.presentation
    const phases = Object.values(p.phaseLabels).filter(Boolean).join(' → ')
    return {
      id: `exercise:${definition.id}`,
      kind: 'exercise',
      topic: 'warmup',
      subject: definition.id,
      title: `热身 · ${definition.displayName}`,
      text: [`动作要领：${p.guidance}`, `练习建议：${p.adviceFallback}`, `动作阶段：${phases}`, `阶段提示：${p.phaseHint}`, `准备姿势：${p.coach.preparationText}`].join('\n'),
      keywords: [definition.displayName, p.subtitle, '热身'],
      citations: [RULE_CITATIONS.warmup],
    }
  })
}

function sourceChunks(): KnowledgeChunk[] {
  return SCORING_SOURCES.map((source) => ({
    id: `source:${source.id}`,
    kind: 'source',
    topic: 'general',
    subject: null,
    title: `来源 · ${source.title}`,
    text: [`${source.organization}${source.published ? `，${source.published}` : ''}${source.identifier ? `，${source.identifier}` : ''}。`,
      `在 FormPilot 中的用途：${source.usedFor}`, `核实状态：${VERIFICATION_LABEL[source.verification]}。`].join('\n'),
    keywords: [source.title, source.organization, '来源', '依据', '标准'],
    citations: [citationOf(source)],
  }))
}

/** Product safety rules, worded as on the AI Coach profile page and the scoring basis. */
const SAFETY_TEXTS: ReadonlyArray<[string, string, string[]]> = [
  ['safety:stop', '出现疼痛加重、眩晕、近期受伤或术后情况：请停止训练并咨询医生或康复治疗师。AI Coach 在画像中出现这些风险时会暂停推荐，不展示任何功法、章节或游戏。', ['疼痛', '眩晕', '受伤', '术后', '头晕', '安全']],
  ['safety:not-medical', 'FormPilot 提供的是运动练习建议，不是诊断或治疗方案。康复辅助内容需要医生或治疗师确认；传统章节名称（例如“理三焦”“去心火”）不代表医学疗效。', ['治疗', '治好', '疗效', '诊断', '康复', '医学']],
  ['safety:comfort', '训练时在舒适范围内完成动作；马步、下蹲、转体和平衡类动作量力而行，可以减小幅度或扶稳。', ['马步', '下蹲', '平衡', '量力', '幅度']],
  ['safety:scores', '评分来自摄像头二维姿态识别和项目规则：跟练相似度衡量与示范的姿态接近程度，不等于动作规范评分；模型的“适配度”只在本次候选内比较，不是医学概率。', ['评分', '相似度', '适配度', '概率', '准确']],
]

function safetyChunks(): KnowledgeChunk[] {
  return SAFETY_TEXTS.map(([id, text, keywords]) => ({
    id, kind: 'safety', topic: 'general', subject: null, title: `安全提示 · ${keywords[0]}`, text, keywords,
    citations: [id === 'safety:scores' ? RULE_CITATIONS.scoring : RULE_CITATIONS.safety],
  }))
}

/** Everyday questions the movement standards do not answer. Lines starting with 「FormPilot 建议」 are the product's own advice, not the source's. */
const GUIDE_TEXTS: ReadonlyArray<{ id: string; title: string; text: string; keywords: string[]; citations: KnowledgeCitation[] }> = [
  { id: 'guide:warm-up', title: '训练常识 · 热身', citations: [GUIDE_CITATIONS.aha], keywords: ['热身', '开练前', '准备活动', '省事'],
    text: '正式练之前先热身 5 到 10 分钟：用慢一点、轻一点的方式活动全身，例如慢走或把要做的动作放慢做。强度越高，热身越长。\nFormPilot 建议：在家只练十来分钟的轻动作，也先慢慢活动一两分钟再开始。' },
  { id: 'guide:stretch', title: '训练常识 · 压腿与拉伸', citations: [GUIDE_CITATIONS.aha, GUIDE_CITATIONS.aaos], keywords: ['压腿', '拉伸', '拉筋', '疼', '弹振', '拉开'],
    text: '拉伸应当有明显的牵拉感，但不能疼，也不要来回弹振；疼不代表拉开了。先热身再拉伸，慢慢拉到位后保持 10 到 30 秒，保持自然呼吸，不要憋气。' },
  { id: 'guide:cool-down', title: '训练常识 · 放松收尾', citations: [GUIDE_CITATIONS.aha], keywords: ['放松', '收尾', '练完', '结束'],
    text: '练完不要马上停下：放慢动作或慢走 5 到 10 分钟，让心跳慢慢降下来；这时肌肉还是热的，适合做轻柔的拉伸。' },
  { id: 'guide:gradual', title: '训练常识 · 停练后恢复与漏练', citations: [GUIDE_CITATIONS.aaos, RULE_CITATIONS.safety], keywords: ['停练', '漏练', '恢复', '补', '循序渐进', '加量'],
    text: '活动量突然加大时最容易受伤，新动作一次只加一两个。\nFormPilot 建议：停练一段时间后，先从平时一半以下的时长和较小的幅度开始，连续几次都舒服再慢慢加；漏练的不用集中补，照常练下一次就好。' },
  { id: 'guide:prevent-sprain', title: '训练常识 · 预防扭伤', citations: [GUIDE_CITATIONS.aaos, RULE_CITATIONS.safety], keywords: ['预防', '扭伤', '崴脚', '脚踝', '鞋'],
    text: '先热身再拉伸，鞋底磨损了就换，活动量慢慢加，不要突然加大。\nFormPilot 建议：在平整、防滑、没有杂物的地面上练；转身和单脚动作放慢，站不稳就扶稳固的支撑物；脚踝反复扭伤或总觉得不稳，先请医生或康复治疗师评估。' },
  { id: 'guide:balance', title: '训练常识 · 站不稳时', citations: [RULE_CITATIONS.safety], keywords: ['站不稳', '站不住', '平衡', '晃', '扶稳', '椅子'],
    text: 'FormPilot 建议：站不稳时扶住墙或稳固、不带轮子的椅背，脚抬低一点，保持时间短一点，稳了再慢慢减少扶的力气；不要闭眼硬撑。' },
  { id: 'guide:knee', title: '训练常识 · 膝盖不好怎么练', citations: [RULE_CITATIONS.safety], keywords: ['膝盖', '膝关节', '关节炎', '练轻一点'],
    text: 'FormPilot 建议：膝盖有旧伤、关节炎或容易不舒服时，在医生允许的范围里练。架子站高，膝盖只微微弯，不下蹲；步子小一点，转身慢一点，脚尖和膝盖朝同一个方向；单脚动作扶着椅背做或跳过；练几分钟就歇一会儿。练的时候或练完以后膝盖疼、肿，就停下来问医生。' },
  { id: 'guide:reach', title: '训练常识 · 做不到示范的幅度', citations: [RULE_CITATIONS.safety], keywords: ['够不着', '摸不到', '弯不下', '抬不高', '幅度'],
    text: 'FormPilot 建议：够不着不算做错，幅度不用和示范一样，做到自己舒服的位置就停，不硬压、不弹、也不让别人帮忙按。弯腰够不着脚时，手到小腿或膝盖就可以，膝盖微微弯也行；练得久了会慢慢够得更低。' },
  { id: 'guide:animal-sound', title: '训练常识 · 五禽戏学的是动作', citations: [RULE_CITATIONS.safety], keywords: ['叫声', '学动物叫'],
    text: '五禽戏学的是虎、鹿、熊、猿、鸟五种动物的动作和神态。FormPilot 的课程里没有学动物叫的要求，学叫声不能代替练动作。' },
  { id: 'guide:claims', title: '训练常识 · 网上的功效说法', citations: [RULE_CITATIONS.safety], keywords: ['长高', '拉长', '减肥', '功效', '真的假的'],
    text: 'FormPilot 建议：跟练能让你多活动身体，把动作练稳、练顺，但没有依据说能把筋拉长、让人长高几厘米或瘦多少斤。网上说的具体数字不要当真，练得舒服、能坚持更重要。' },
  { id: 'guide:breath', title: '训练常识 · 呼吸', citations: [RULE_CITATIONS.safety], keywords: ['呼吸', '憋气', '吸气', '呼气', '喘气'],
    text: 'FormPilot 建议：任何动作都不憋气，憋气不会让动作更有劲。刚开始先自然呼吸，把动作做顺、肩膀放松；动作熟了，再慢慢配合“抬起时吸、落下时呼”，配合不上就回到自然呼吸。' },
  { id: 'guide:tired', title: '训练常识 · 没睡好或很累', citations: [RULE_CITATIONS.safety], keywords: ['没睡', '困', '疲劳', '累', '休息', '改天'],
    text: 'FormPilot 建议：没睡好或很困时可以改天再练；想动一动就缩短到几分钟、减小幅度，不做单脚站立和转身动作。休息一天不会让之前的练习白费。' },
  { id: 'guide:small-space', title: '训练常识 · 地方小、要安静', citations: [RULE_CITATIONS.safety], keywords: ['小空间', '安静', '酒店', '宿舍', '楼下', '床边'],
    text: 'FormPilot 建议：地方小就选站在原地、脚不离地的动作，不做跳跃、跺脚和大步移动；先挪开脚边的杂物，确认地面不滑。' },
]

function guideChunks(): KnowledgeChunk[] {
  return GUIDE_TEXTS.map((item) => ({ id: item.id, kind: 'safety', topic: 'general', subject: null, title: item.title, text: item.text, keywords: item.keywords, citations: item.citations }))
}

function gameChunks(): KnowledgeChunk[] {
  const titles = (pick: (guide: (typeof ISLAND_HOW_TO_PLAY)[string]) => boolean) => ISLAND_GAMES.filter((game) => pick(ISLAND_HOW_TO_PLAY[game.id])).map((game) => game.title).join('、')
  const overview: KnowledgeChunk = {
    id: 'game:overview', kind: 'game', topic: 'games', subject: null, title: '体感游戏 · 岛上有哪些',
    text: [
      `有哪些：${titles(() => true)}。`, `可以坐着玩：${titles((guide) => !!guide.seated)}。`, `主要动手：${titles((guide) => guide.uses === 'hands')}。`,
      `会动到腿：${titles((guide) => guide.uses === 'legs')}。`, '在哪里：打开游戏中心，点海岛上的地点就能玩。',
    ].join('\n'),
    keywords: ['体感游戏', '有哪些游戏', '有什么游戏', '海岛', '坐着玩', '活动腿'],
    citations: [RULE_CITATIONS.games],
  }
  return [overview, ...ISLAND_GAMES.map((game): KnowledgeChunk => {
    const guide = ISLAND_HOW_TO_PLAY[game.id]
    return {
      id: `game:${game.id}`, kind: 'game', topic: 'games', subject: game.id, title: `体感游戏 · ${game.title}`,
      text: [`玩法：${guide.play}`, `活动到：${guide.body}。`, ...(guide.advice ? [`FormPilot 建议：${guide.advice}`] : []), `在哪里：游戏中心，海岛上的“${game.place}”。`].join('\n'),
      keywords: [game.title, ...(guide.names ?? []), game.place, '体感游戏', '怎么玩', '玩法'],
      citations: [RULE_CITATIONS.games],
    }
  })]
}

let cached: ReadonlyArray<KnowledgeChunk> | null = null

export function buildKnowledgeBase(): ReadonlyArray<KnowledgeChunk> {
  if (!cached) cached = Object.freeze([...CRITERIA.map(criterionChunk), ...routineChunks(), ...exerciseChunks(), ...gameChunks(), ...sourceChunks(), ...safetyChunks(), ...guideChunks()])
  return cached
}
