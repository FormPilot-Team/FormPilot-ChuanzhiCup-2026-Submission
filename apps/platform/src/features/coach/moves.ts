import type { ExerciseId } from '../exercises/types'

/**
 * The six warm-up movements, shown by our digital human coach (scripts/coach/moves.py): a film for the demonstration window and
 * single pictures for demo mode. The coach returns the way she came, so only the pictures of the way out exist.
 */
export interface CoachMove {
  film: string
  /** The key position in portrait format; its measured joints are in `/assets/coach-<movement>.pose.json`. */
  still: string
  /** The key position in the format of the film. */
  key: string
  /** One cycle for demo mode. */
  sequence: ReadonlyArray<CoachMovePicture>
}

export interface CoachMovePicture { id: string; src: string; durationMs: number }

/** One way out and back, in ms. `pictures`: how many it has; `pause`: how long the coach stands before it. */
interface Way { side?: 'left' | 'right'; pictures: number; pause: number; out: number; hold: number; back: number }

const base = (id: ExerciseId) => `/assets/coach/moves/${id.replaceAll('_', '-')}`

/** 0 is the rest position, then come the pictures of every way out. */
export const coachMovePicture = (id: ExerciseId, number: number): string => `${base(id)}/${String(number).padStart(2, '0')}.webp`

const move = (id: ExerciseId, key: number, sequence: ReadonlyArray<CoachMovePicture>): CoachMove =>
  Object.freeze({ film: `${base(id)}.mp4`, still: `${base(id)}.webp`, key: coachMovePicture(id, key), sequence })

function outAndBack(id: ExerciseId, ...ways: ReadonlyArray<Way>): CoachMove {
  const sequence: CoachMovePicture[] = []
  let before = 0
  for (const { side, pictures, pause, out, hold, back } of ways) {
    const show = (name: string, number: number, durationMs: number) => sequence.push({ id: side ? `${side}-${name}` : name, src: coachMovePicture(id, number), durationMs })
    show('rest', 0, pause)
    for (let step = 1; step < pictures; step += 1) show(`out-${step}`, before + step, out / pictures)
    show('key', before + pictures, hold)
    for (let step = pictures - 1; step > 0; step -= 1) show(`back-${step}`, before + step, back / pictures)
    before += pictures
  }
  return move(id, ways[0].pictures, sequence)
}

/** The tempo is that of the films. The first pause is long enough for the standing baseline of squat and knee raise. */
export const COACH_MOVES: Readonly<Record<ExerciseId, CoachMove>> = Object.freeze({
  shoulder_rotation: move('shoulder_rotation', 14, Array.from({ length: 50 }, (_, number) => ({ id: `turn-${number}`, src: coachMovePicture('shoulder_rotation', number), durationMs: 66 }))),
  overhead_raise: outAndBack('overhead_raise', { pictures: 22, pause: 1800, out: 1470, hold: 600, back: 1530 }),
  lateral_raise: outAndBack('lateral_raise', { pictures: 19, pause: 1600, out: 1270, hold: 530, back: 1400 }),
  step_jack: outAndBack('step_jack',
    { side: 'left', pictures: 10, pause: 1600, out: 670, hold: 230, back: 700 },
    { side: 'right', pictures: 10, pause: 500, out: 670, hold: 230, back: 700 }),
  squat: outAndBack('squat', { pictures: 25, pause: 2400, out: 1730, hold: 600, back: 1730 }),
  knee_raise: outAndBack('knee_raise',
    { side: 'left', pictures: 6, pause: 1800, out: 480, hold: 370, back: 520 },
    { side: 'right', pictures: 8, pause: 600, out: 530, hold: 270, back: 570 }),
})
