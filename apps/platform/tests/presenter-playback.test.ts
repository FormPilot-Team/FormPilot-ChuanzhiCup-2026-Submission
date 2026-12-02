import { describe, expect, it, vi } from 'vitest'
import {
  applySplitAlpha,
  followPresenterClock,
} from '../src/features/demo/presenterPlayback'

function createMaster(overrides: Partial<HTMLVideoElement> = {}) {
  return Object.freeze({
    currentTime: 10,
    src: '/routine-original.mp4',
    muted: false,
    playbackRate: 1.25,
    paused: false,
    ended: false,
    seeking: false,
    readyState: 4,
    play: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(),
    load: vi.fn(),
    ...overrides,
  }) as unknown as HTMLVideoElement
}

function createDisplay(currentTime = 10, overrides: Partial<HTMLVideoElement> = {}) {
  let clock = currentTime
  const seek = vi.fn((time: number) => { clock = time })
  const display = {
    get currentTime() { return clock },
    set currentTime(time: number) { seek(time) },
    muted: false,
    playbackRate: 1,
    paused: true,
    readyState: 4,
    play: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(),
    ...overrides,
  }
  return { display: display as unknown as HTMLVideoElement, seek }
}

describe('followPresenterClock', () => {
  it('synchronizes only the display and leaves the canonical training media untouched', () => {
    const master = createMaster()
    const { display, seek } = createDisplay(2)

    followPresenterClock(master, display)

    expect(seek).toHaveBeenCalledExactlyOnceWith(10)
    expect(display.muted).toBe(true)
    expect(display.playbackRate).toBe(1.25)
    expect(display.play).toHaveBeenCalledOnce()
    // The frozen master also makes any attempted property write fail this test.
    expect(master).toMatchObject({
      currentTime: 10,
      src: '/routine-original.mp4',
      muted: false,
      playbackRate: 1.25,
      paused: false,
      ended: false,
      seeking: false,
    })
    expect(master.play).not.toHaveBeenCalled()
    expect(master.pause).not.toHaveBeenCalled()
    expect(master.load).not.toHaveBeenCalled()
  })

  it.each(['paused', 'ended', 'seeking'] as const)(
    'pauses the display when the master is %s',
    (state) => {
      const master = createMaster({ [state]: true })
      const { display } = createDisplay(10, { paused: false })

      followPresenterClock(master, display)

      expect(display.pause).toHaveBeenCalledOnce()
      expect(display.play).not.toHaveBeenCalled()
      expect(master.pause).not.toHaveBeenCalled()
    },
  )

  it.each([9.83, 10.17])('avoids unnecessary seeks for small drift at %s seconds', (time) => {
    const { display, seek } = createDisplay(time, { paused: false })

    followPresenterClock(createMaster(), display)

    expect(seek).not.toHaveBeenCalled()
    expect(display.currentTime).toBe(time)
  })

  it('does not seek when drift is exactly the 0.18 second tolerance', () => {
    const { display, seek } = createDisplay(0.18)

    followPresenterClock(createMaster({ currentTime: 0 }), display)

    expect(seek).not.toHaveBeenCalled()
  })

  it.each([9.81, 10.19])('corrects significant drift in either direction at %s seconds', (time) => {
    const { display, seek } = createDisplay(time)

    followPresenterClock(createMaster(), display)

    expect(seek).toHaveBeenCalledExactlyOnceWith(10)
  })

  it.each(['paused', 'seeking'] as const)('forces alignment during a user %s state', (state) => {
    const master = createMaster({ [state]: true })
    const { display, seek } = createDisplay(10.05)

    followPresenterClock(master, display, true)

    expect(seek).toHaveBeenCalledExactlyOnceWith(10)
    expect(display.pause).toHaveBeenCalledOnce()
    expect(display.play).not.toHaveBeenCalled()
  })

  it('waits for display metadata before seeking or starting media', () => {
    const { display, seek } = createDisplay(0, { readyState: 0 })

    followPresenterClock(createMaster(), display, true)

    expect(seek).not.toHaveBeenCalled()
    expect(display.play).not.toHaveBeenCalled()
    expect(display.pause).not.toHaveBeenCalled()
    expect(display.muted).toBe(true)
    expect(display.playbackRate).toBe(1.25)
  })

  it('starts a paused display while the training master is playing', () => {
    const { display } = createDisplay()

    followPresenterClock(createMaster(), display)

    expect(display.play).toHaveBeenCalledOnce()
    expect(display.pause).not.toHaveBeenCalled()
  })

  it('does not repeatedly start an already playing display', () => {
    const { display } = createDisplay(10, { paused: false })

    followPresenterClock(createMaster(), display)

    expect(display.play).not.toHaveBeenCalled()
    expect(display.pause).not.toHaveBeenCalled()
  })

  it('reports rejected display playback without interrupting the training master', async () => {
    const master = createMaster()
    const { display } = createDisplay(10, {
      play: vi.fn().mockRejectedValue(new Error('Playback unavailable')),
    })
    const onFailure = vi.fn()

    followPresenterClock(master, display, false, onFailure)
    await Promise.resolve()

    expect(onFailure).toHaveBeenCalledOnce()
    expect(master.currentTime).toBe(10)
    expect(master.paused).toBe(false)
    expect(master.pause).not.toHaveBeenCalled()
    expect(master.play).not.toHaveBeenCalled()
    expect(master.load).not.toHaveBeenCalled()
  })

  it('handles a rejected display play when no failure callback is supplied', async () => {
    const { display } = createDisplay(10, {
      play: vi.fn().mockRejectedValue(new Error('Playback unavailable')),
    })

    followPresenterClock(createMaster(), display)
    await Promise.resolve()

    expect(display.play).toHaveBeenCalledOnce()
  })
})

describe('applySplitAlpha', () => {
  it('uses black, grey and white masks while preserving the source colors and mask bytes', () => {
    const rgba = new Uint8ClampedArray([20, 30, 40, 17, 50, 60, 70, 23, 80, 90, 100, 0])
    const mask = new Uint8ClampedArray([0, 0, 0, 255, 128, 128, 128, 0, 255, 255, 255, 19])
    const originalMask = mask.slice()

    applySplitAlpha(rgba, mask)

    expect([...rgba]).toEqual([20, 30, 40, 0, 50, 60, 70, 128, 80, 90, 100, 255])
    expect(mask).toEqual(originalMask)
  })

  it('averages and rounds RGB mask values without using mask alpha', () => {
    const rgba = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255])
    const mask = new Uint8ClampedArray([0, 0, 2, 255, 10, 11, 12, 0])

    applySplitAlpha(rgba, mask)

    expect([...rgba]).toEqual([1, 2, 3, 1, 4, 5, 6, 11])
  })

  it('supports an inverted mask', () => {
    const rgba = new Uint8ClampedArray([1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0])
    const mask = new Uint8ClampedArray([0, 0, 0, 0, 128, 128, 128, 255, 255, 255, 255, 0])

    applySplitAlpha(rgba, mask, true)

    expect([...rgba]).toEqual([1, 2, 3, 255, 4, 5, 6, 127, 7, 8, 9, 0])
  })

  it.each([
    [4, 8],
    [8, 4],
    [3, 3],
    [5, 5],
  ])('rejects invalid frame dimensions of %s and %s bytes', (colorLength, maskLength) => {
    const rgba = new Uint8ClampedArray(colorLength).fill(42)
    const before = rgba.slice()

    expect(() => applySplitAlpha(rgba, new Uint8ClampedArray(maskLength))).toThrow(
      'Mismatched alpha frame dimensions',
    )
    expect(rgba).toEqual(before)
  })

  it('accepts empty frames', () => {
    expect(() => applySplitAlpha(new Uint8ClampedArray(), new Uint8ClampedArray())).not.toThrow()
  })
})
