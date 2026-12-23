import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BrowserSpeechAdapter } from '../src/adapters/speech/BrowserSpeechAdapter'
import { FALLBACK_RECOVERY_MESSAGE } from '../src/features/feedback/FeedbackPolicy'
import { ROUTINE_PROGRAMS } from '../src/features/routines/programs'
import { routineClosingVoice, routinePreparationVoice } from '../src/features/routines/routineCourse'
import CLIPS from '../src/features/voice/companion/clips.json'
import { COMPANION_CONFIG, CompanionDirector, type CompanionMoment, type CompanionPrompt } from '../src/features/voice/companion/director'
import { COMPANION_LINES, companionClips, hasCompanionLine, say, spokenSeconds } from '../src/features/voice/companion/pack'
import NECK_LESSON from '../../../packages/motion-core/lessons/neck-shoulder-3min.json'
import { FAMILY_ROLES } from '../src/features/family/familyStore'
import { CHECK_TIMING } from '../src/features/vitality/protocol'
import { welcomeLines } from '../src/features/vitality/greeting'
import { deriveCourseVoiceEvents, VoiceGuidePolicy } from '../src/features/voice/VoiceGuidePolicy'
import { REQUIREMENTS } from '../src/features/workshop/catalog'
import type { CourseSnapshot } from '../src/features/course/CourseController'

const chinese = (source: string) => [...source.matchAll(/'([^'\n]*[\u4e00-\u9fff][^'\n]*)'/gu)].map((match) => match[1])
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

describe('companion voice pack', () => {
  it('has a clip on disk for every line and no stray file', () => {
    const files = readdirSync(new URL('../public/assets/voice/companion/', import.meta.url)).filter((name) => name.endsWith('.mp3')).map((name) => name.slice(0, -4)).sort()
    expect(files).toEqual(COMPANION_LINES.map((line) => line.id).sort())
    expect(Object.keys(CLIPS).sort()).toEqual(files)
    for (const id of files) {
      const url = new URL(`../public/assets/voice/companion/${id}.mp3`, import.meta.url)
      expect(existsSync(url) && statSync(url).size, id).toBeGreaterThan(1500)
    }
  })

  it('covers every correction and recovery the training rules can say', () => {
    const rules = readdirSync(new URL('../src/features/exercises/', import.meta.url), { withFileTypes: true })
      .filter((entry) => entry.isDirectory()).flatMap((entry) => chinese(read(`src/features/exercises/${entry.name}/rules.ts`))).filter((text) => text.length > 3)
    const recovery = chinese(read('src/features/feedback/FeedbackPolicy.ts'))
    const framing = [...read('src/features/framing/framingProfiles.ts').matchAll(/notInFrame: '([^']+)'/gu)].map((match) => match[1])
    const routine = chinese(read('src/features/routines/followAlong/feedbackPolicy.ts')).filter((text) => !/^(正在比对|动作与示范高度一致)/u.test(text))
    const workshop = Object.values(REQUIREMENTS).map((item) => `${item.feedback}。`)
    const fixed = [...chinese(read('src/features/voice/EncouragementPolicy.ts')), '请回到画面中。', '已暂停。', '训练已暂停。', '继续跟练。', '继续训练。', '完成一半了，保持节奏。', '最后一次。', '三', '二', '一', FALLBACK_RECOVERY_MESSAGE]
    expect(rules.length).toBeGreaterThan(40)
    expect([...rules, ...recovery, ...framing, ...routine, ...workshop, ...fixed].filter((text) => !companionClips(text))).toEqual([])
  })

  it('has a cue for every movement, and each cue fits inside its movement', () => {
    for (const program of ROUTINE_PROGRAMS) {
      for (const chapter of program.chapters) {
        const clips = companionClips(say(chapter.id))
        expect(clips, chapter.id).toHaveLength(1)
        if (chapter.id !== 'tjq-24') expect(spokenSeconds(say(chapter.id)), chapter.id).toBeLessThan(chapter.endSeconds - chapter.startSeconds)
      }
      for (const scope of [{ kind: 'full' } as const, { kind: 'form', chapterId: program.chapters[1].id } as const]) {
        expect(companionClips(routinePreparationVoice(program, scope, 3))).not.toBeNull()
      }
    }
  })

  it('covers every line of the warm-up course', () => {
    const exercises = ([['shoulder_rotation', '肩部环绕'], ['overhead_raise', '双臂上举'], ['lateral_raise', '侧平举'], ['step_jack', '侧步开合'], ['squat', '徒手深蹲'], ['knee_raise', '交替提膝']] as const).map(([id, name]) => ({ id, name }))
    const at = (state: CourseSnapshot['state'], stepIndex: number): CourseSnapshot => ({ state, stepIndex, countdown: 3, elapsedMs: 0, transitionRemainingMs: 0 })
    const events = exercises.flatMap((_, index) => [
      ...deriveCourseVoiceEvents(index ? at('TRANSITION', index - 1) : undefined, at('PREPARING', index), exercises, 0, say('hi_2')),
      ...deriveCourseVoiceEvents(at('COUNTDOWN', index), at('ACTIVE', index), exercises, 0),
      ...deriveCourseVoiceEvents(at('ACTIVE', index), at(index === 5 ? 'COURSE_COMPLETE' : 'TRANSITION', index), exercises, 0),
    ])
    expect(events).toHaveLength(14)
    // Each exercise can also be trained on its own, with its own introduction.
    for (const exercise of exercises) events.push(...deriveCourseVoiceEvents(undefined, at('PREPARING', 0), [exercise], 0, say('hi_1')))
    expect(events).toHaveLength(20)
    expect(events.filter((event) => !companionClips(event.text as string))).toEqual([])
  })

  it('has every line that 今日, 快筛, 颈肩课, 接力 and the island say', () => {
    const used = new Set<string>()
    const scan = (folder: string) => {
      for (const entry of readdirSync(new URL(`../${folder}`, import.meta.url), { withFileTypes: true })) {
        if (entry.isDirectory()) scan(`${folder}/${entry.name}`)
        else if (/\.tsx?$/u.test(entry.name)) for (const [, id] of read(`${folder}/${entry.name}`).matchAll(/'((?:today|level|cards|chk|les|relay|isl)_[a-z_]+)'/gu)) used.add(id)
      }
    }
    for (const folder of ['src/features/vitality', 'src/features/lessons', 'src/features/island', 'src/features/family', 'src/pages/Today', 'src/pages/Lessons', 'src/pages/Web', 'src/components']) scan(folder)
    for (const [, id] of JSON.stringify(NECK_LESSON).matchAll(/"((?:les|chk)_[a-z_]+|lost)"/gu)) used.add(id)
    for (const role of FAMILY_ROLES) for (const hour of [3, 8, 12, 15, 20]) for (const id of welcomeLines(role, new Date(2026, 11, 23, hour).getTime(), hour === 8)) used.add(id)
    expect(used.size).toBeGreaterThan(75)
    expect([...used].filter((id) => !hasCompanionLine(id) || companionClips(say(id))?.length !== 1)).toEqual([])
    // No line of the new pages was recorded for nothing.
    expect(COMPANION_LINES.map((line) => line.id).filter((id) => /^(day|today|level|cards|chk|les|relay|isl)_/u.test(id) && !used.has(id))).toEqual([])
  })

  it('explains the squats before the twenty seconds start, and the other foot before it is needed', () => {
    const ms = (id: string) => spokenSeconds(say(id)) * 1000
    expect(ms('chk_squat')).toBeLessThan(CHECK_TIMING.introMs.squat)
    expect(ms('chk_swap')).toBeLessThan(CHECK_TIMING.swapMs)
    expect(ms('chk_last')).toBeLessThan(4000)
  })

  it('fits every breathing line of the lesson into its breath', () => {
    const ms = (id: string) => spokenSeconds(say(id)) * 1000
    for (const step of NECK_LESSON.steps) {
      if (step.kind !== 'breath') continue
      const voice = step.voice as { lead: string; in: string; out: string }
      expect(ms(voice.lead), voice.lead).toBeLessThan(step.leadMs)
      expect(ms(voice.in), voice.in).toBeLessThan(step.inMs ?? 0)
      expect(ms(voice.out), voice.out).toBeLessThan(step.outMs ?? 0)
    }
  })

  it('leaves unknown text to the browser voice', () => {
    expect(companionClips('这句话没有录过。')).toBeNull()
    expect(companionClips('最后一次。这句话没有录过。')).toBeNull()
    expect(companionClips('')).toBeNull()
  })

  it('closes with what the report says', () => {
    const regions = { arms: 60, torso: 85, legs: 80 }
    expect(routineClosingVoice({ similarity: 78, band: 'fair', weakestRegion: 'arms', regions })).toBe(say('sum_mid', 'focus_arms', 'done_follow', 'cool'))
    expect(routineClosingVoice({ similarity: 84, band: 'high', weakestRegion: 'legs', regions })).toBe(say('sum_high', 'done_follow', 'cool'))
    expect(routineClosingVoice({ similarity: null, band: null, weakestRegion: null, regions: { arms: null, torso: null, legs: null } })).toBe(say('done_follow', 'cool'))
    expect(companionClips(routineClosingVoice({ similarity: 40, band: 'low', weakestRegion: 'legs', regions: { arms: 50, torso: 60, legs: 20 } }))).toHaveLength(4)
  })
})

describe('CompanionDirector', () => {
  const run = (director: CompanionDirector, from: number, to: number, moment: Partial<CompanionMoment>, speakingFor = 3000) => {
    const said: Array<CompanionPrompt & { at: number }> = []
    let until = -1
    for (let now = from; now <= to; now += 100) {
      const prompt = director.update({ now, seconds: now / 1000, rate: 1, following: true, inSync: false, speaking: now < until, ...moment })
      if (prompt) { said.push({ ...prompt, at: now }); until = now + speakingFor }
    }
    return said
  }

  it('says the cue of a movement once, then keeps quiet before the first care line', () => {
    const director = new CompanionDirector({ startSeconds: 0, endSeconds: 120 })
    director.enter({ id: 'bdj-1', endSeconds: 120 })
    const said = run(director, 0, 60_000, {})
    expect(said[0]).toMatchObject({ kind: 'guide', text: say('bdj-1') })
    expect(said[1].at - said[0].at).toBeGreaterThanOrEqual(COMPANION_CONFIG.careQuietMs)
    expect(said.slice(1).every((item) => companionClips(item.text)?.[0].id.startsWith('care_'))).toBe(true)
  })

  it('praises only while the person keeps up, and never twice in a row', () => {
    const director = new CompanionDirector({ startSeconds: 0, endSeconds: 170 })
    director.enter({ id: 'none', endSeconds: 170 })
    const kinds = run(director, 0, 150_000, { inSync: true }).map((item) => companionClips(item.text)?.[0].id.split('_')[0])
    expect(kinds.slice(0, 4)).toEqual(['praise', 'care', 'praise', 'care'])
    const away = new CompanionDirector({ startSeconds: 0, endSeconds: 170 })
    away.enter({ id: 'none', endSeconds: 170 })
    expect(run(away, 0, 150_000, {}).some((item) => companionClips(item.text)?.[0].id.startsWith('praise'))).toBe(false)
  })

  it('marks half-way and nearly done once in a long session', () => {
    const director = new CompanionDirector({ startSeconds: 0, endSeconds: 300 })
    director.enter({ id: 'none', endSeconds: 300 })
    const ids = run(director, 0, 299_000, {}).map((item) => companionClips(item.text)?.[0].id)
    expect(ids.filter((id) => id === 'half')).toHaveLength(1)
    expect(ids.filter((id) => id === 'almost')).toHaveLength(1)
    expect(ids.indexOf('half')).toBeLessThan(ids.indexOf('almost'))
  })

  it('is silent while paused and skips a cue that no longer fits', () => {
    const director = new CompanionDirector({ startSeconds: 0, endSeconds: 60 })
    director.enter({ id: 'bdj-1', endSeconds: 60 })
    expect(run(director, 0, 40_000, { following: false })).toEqual([])
    expect(run(director, 58_500, 60_000, {})).toEqual([])
  })
})

describe('voice guide timing with full sentences', () => {
  const context = { muted: false, available: true, paused: false }

  it('lets the closing line of an exercise finish before the next introduction', () => {
    const policy = new VoiceGuidePolicy()
    expect(policy.handle({ kind: 'exercise_switch', at: 0 }, { ...context, currentPriority: 2, currentEvent: 'transition' })).toEqual({ kind: 'drop' })
    expect(policy.handle({ kind: 'preparation', text: '准备', at: 0 }, { ...context, currentPriority: 2, currentEvent: 'transition' })).toMatchObject({ kind: 'speak', interrupt: false })
  })

  it('counts down even if the introduction is still being said', () => {
    expect(new VoiceGuidePolicy().handle({ kind: 'countdown', text: '三', at: 0 }, { ...context, currentPriority: 2, currentEvent: 'preparation' })).toMatchObject({ kind: 'speak', interrupt: true })
  })
})

describe('BrowserSpeechAdapter with recorded clips', () => {
  class FakeAudio {
    static made: FakeAudio[] = []
    preload = ''
    ended = false
    played = false
    paused = false
    onplaying: (() => void) | null = null
    onended: (() => void) | null = null
    onerror: ((event?: unknown) => void) | null = null
    constructor(readonly url: string) { FakeAudio.made.push(this) }
    play() { this.played = true; this.onplaying?.(); return Promise.resolve() }
    pause() { this.paused = true }
    finish() { this.ended = true; this.onended?.() }
  }
  const spoken: string[] = []
  const playing = () => FakeAudio.made.filter((audio) => audio.played)
  const clips = (message: string) => message.includes('没录') ? null
    : message.split('。').filter(Boolean).map((text) => ({ id: text, url: `/${text}.mp3`, say: `说${text}`, seconds: 1 }))

  beforeEach(() => {
    vi.useFakeTimers()
    FakeAudio.made = []
    spoken.length = 0
    vi.stubGlobal('Audio', FakeAudio)
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(readonly text: string) {} })
    vi.stubGlobal('window', {
      setTimeout, clearTimeout,
      speechSynthesis: { speak: (item: { text: string }) => spoken.push(item.text), cancel: () => {}, getVoices: () => [], addEventListener: () => {}, removeEventListener: () => {} },
    })
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('plays the parts one after another and captions what is really said', () => {
    const adapter = new BrowserSpeechAdapter(null, clips)
    const captions: Array<string | undefined> = []
    adapter.onPlaybackStateChange((state) => captions.push(state.isSpeaking ? state.currentMessage : '-'))
    adapter.speak('甲。乙。', 2, false, 'preparation')
    vi.runAllTimers()
    expect(playing().map((audio) => audio.url)).toEqual(['/甲.mp3'])
    playing()[0].finish()
    expect(adapter.currentPriority()).toBe(2)
    vi.runAllTimers()
    playing()[1].finish()
    expect(captions).toEqual(['-', '说甲', '说乙', '-'])
    expect(adapter.currentPriority()).toBeUndefined()
    expect(spoken).toEqual([])
  })

  it('stops at once, drops the remaining parts and starts the interrupting line', () => {
    const adapter = new BrowserSpeechAdapter(null, clips)
    adapter.speak('甲。乙。', 2, false, 'preparation')
    vi.runAllTimers()
    adapter.speak('丙。', 1, true, 'pause')
    vi.runAllTimers()
    expect(playing()[0].paused).toBe(true)
    expect(playing().map((audio) => audio.url)).toEqual(['/甲.mp3', '/丙.mp3'])
    expect(adapter.currentEvent()).toBe('pause')
  })

  it('queues a line that does not interrupt', () => {
    const adapter = new BrowserSpeechAdapter(null, clips)
    adapter.speak('甲。', 2, false, 'transition')
    vi.runAllTimers()
    adapter.speak('乙。', 2, false, 'preparation')
    vi.runAllTimers()
    expect(playing()).toHaveLength(1)
    playing()[0].finish()
    vi.runAllTimers()
    expect(playing().map((audio) => audio.url)).toEqual(['/甲.mp3', '/乙.mp3'])
    expect(adapter.currentEvent()).toBe('preparation')
  })

  it('says the newest waiting line when it arrives during the breath between two lines', () => {
    const adapter = new BrowserSpeechAdapter(null, clips)
    adapter.speak('甲。', 2, false, 'transition')
    vi.runAllTimers()
    adapter.speak('乙。', 2, false, 'preparation')
    vi.runAllTimers()
    playing()[0].finish()
    adapter.speak('丙。', 2, false, 'start')
    vi.advanceTimersByTime(10)
    expect(playing()).toHaveLength(1)
    vi.runAllTimers()
    expect(playing().map((audio) => audio.url)).toEqual(['/甲.mp3', '/丙.mp3'])
  })

  it('stays quiet, instead of changing to the system voice, while the browser still waits for a first click', async () => {
    let allowed = false
    vi.stubGlobal('Audio', class extends FakeAudio {
      play() { return allowed ? super.play() : Promise.reject(Object.assign(new Error('click first'), { name: 'NotAllowedError' })) }
    })
    const adapter = new BrowserSpeechAdapter(null, clips)
    adapter.speak('甲。乙。', 2, false, 'preparation')
    await vi.runAllTimersAsync()
    expect(spoken).toEqual([])
    expect(adapter.currentPriority()).toBeUndefined()
    allowed = true
    adapter.speak('丙。', 2, false, 'start')
    await vi.runAllTimersAsync()
    expect(playing().map((audio) => audio.url)).toEqual(['/丙.mp3'])
  })

  it('falls back to the browser voice for unknown text and for a clip that cannot play', () => {
    const adapter = new BrowserSpeechAdapter(null, clips)
    adapter.speak('没录过的话。', 2, false, 'start')
    vi.runAllTimers()
    expect(spoken).toEqual(['没录过的话。'])
    adapter.cancel()
    adapter.speak('甲。', 2, false, 'start')
    vi.runAllTimers()
    playing()[0].onerror?.()
    expect(spoken).toEqual(['没录过的话。', '甲。'])
  })

  it('stays available without any browser voice', () => {
    vi.stubGlobal('window', { setTimeout, clearTimeout })
    expect(new BrowserSpeechAdapter(null, clips).isAvailable()).toBe(true)
    expect(new BrowserSpeechAdapter(null, null).isAvailable()).toBe(false)
  })
})
