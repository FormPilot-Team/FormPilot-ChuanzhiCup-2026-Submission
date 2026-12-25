/**
 * FormPilot's digital coach: one character everywhere, the young woman in the linen tang suit who also shows the routines,
 * the check and the six warm-up movements (`features/coach/moves.ts`). `scripts/coach/moves.py` cuts these transparent
 * pictures out of her key pictures: the welcome picture (head to chest), the bust for round avatars (the whole head and the
 * collar) and the standing portrait of the warm-up dock.
 */

/** A coach picture and how Home frames it. */
export interface CoachImageAsset {
  src: string
  /** Intrinsic size in pixels, so the layout never jumps while it loads. */
  width: number
  height: number
  /**
   * `transparent`: a cut-out (PNG/WebP with alpha), shown as it is.
   * `light`: drawn on a flat white or off-white canvas; shown with `mix-blend-mode: multiply` so the canvas melts into
   * the light page instead of showing a box.
   */
  background: 'transparent' | 'light'
  /** CSS object-position used when a narrow screen crops the picture: keep the face in frame. */
  focus: string
  /** The picture is cut off at the bottom (a half-body crop): fade that edge into the page. */
  fadeBottom: boolean
  /**
   * Where the welcome bubble's top-right corner sits, as CSS `right` / `top` inside the picture box; its tail leaves
   * that corner towards the coach. Pick empty space beside her that clears the face and the shoulders.
   */
  bubble: { right: string; top: string }
}

/** The shipped welcome picture. Also the fallback for any replacement. */
export const COACH_WELCOME_PORTRAIT: CoachImageAsset = Object.freeze({
  src: '/assets/coach/coach-welcome.webp',
  width: 765,
  height: 744,
  background: 'transparent',
  focus: '50% 22%',
  fadeBottom: true,
  // Beside her head (it begins 26 % across) and above the shoulders (they begin 65 % down).
  bubble: { right: '77%', top: '24%' },
})

/**
 * The Home hero coach. This is the only line to change when the formal welcome-pose picture arrives: put the file
 * under `public/assets/coach/` (transparent PNG/WebP preferred, a white canvas also works with `background: 'light'`)
 * and describe it here. The hero keeps its layout; if the new file fails to load it shows COACH_WELCOME_FALLBACK.
 */
export const COACH_WELCOME_ASSET: CoachImageAsset = COACH_WELCOME_PORTRAIT

/** Shown when COACH_WELCOME_ASSET cannot be loaded. */
export const COACH_WELCOME_FALLBACK: CoachImageAsset = COACH_WELCOME_PORTRAIT

/** A square, transparent bust of the coach for round avatars. */
export interface CoachAvatarAsset {
  src: string
  width: number
  height: number
  background: 'transparent'
}

/**
 * Every small round coach picture (32–64 px: realtime feedback, the 问 AI 教练 button and panel, reports, the workshop)
 * shows this bust through `CoachAvatar`. Never put a full-body picture in a round avatar, and never crop one per page.
 */
export const COACH_AVATAR_ASSET: CoachAvatarAsset = Object.freeze({
  src: '/assets/coach/coach-avatar.webp',
  width: 256,
  height: 256,
  background: 'transparent',
})

export const COACH_NAME = 'FormPilot 教练'
