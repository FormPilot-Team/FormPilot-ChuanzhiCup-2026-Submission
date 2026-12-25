import { expect, test } from '@playwright/test'

test('Hybrid AI Coach renders demo, camera, and coach-feedback columns without replacing CameraPanel', async ({ page }) => {
  await page.goto('/?demo=1&exercise=lateral_raise')

  const layout = page.getByTestId('hybrid-training-layout')
  await expect(layout).toBeVisible()
  // Web V1.1 C3: the camera is the main picture; the demonstration window, the count and the coach share one column.
  await expect(layout.locator(':scope > *')).toHaveCount(2)
  await expect(layout).toHaveAttribute('data-layout', 'camera-primary')
  await expect(layout.locator('[data-layout-region="side"]').getByTestId('demonstration-panel')).toBeVisible()
  await expect(page.getByTestId('demonstration-panel')).toHaveAttribute('data-demo-exercise', 'lateral_raise')
  await expect(page.getByRole('heading', { name: /我的画面/ })).toBeVisible()
  await expect(page.getByTestId('warmup-count')).toBeVisible()
  await expect(page.getByRole('img', { name: '演示模式中的侧平举人物' })).toBeVisible()
  await page.getByTestId('details-toggle').click()
  await expect(page.getByTestId('ai-coach-feedback-dock')).toBeVisible()
  await expect(page.getByTestId('static-ai-coach-slot')).toBeVisible()
  await expect(page.getByTestId('realtime-feedback-slot')).toBeVisible()
})

test('all six V1 demonstration videos load as real, muted browser media', async ({ page }) => {
  const exercises = [
    ['shoulder_rotation', '/assets/coach/moves/shoulder-rotation.mp4', 1280, 720],
    ['overhead_raise', '/assets/coach/moves/overhead-raise.mp4', 1280, 720],
    ['lateral_raise', '/assets/coach/moves/lateral-raise.mp4', 1280, 720],
    ['step_jack', '/assets/coach/moves/step-jack.mp4', 1280, 720],
    ['squat', '/assets/coach/moves/squat.mp4', 1280, 720],
    ['knee_raise', '/assets/coach/moves/knee-raise.mp4', 1280, 720],
  ] as const

  for (const [exerciseId, source, width, height] of exercises) {
    await page.goto(`/?demo=1&exercise=${exerciseId}`)
    const demonstration = page.getByTestId('demonstration-panel')
    await expect(demonstration).toHaveAttribute('data-demo-source', source)
    await expect(demonstration).toHaveAttribute('data-media-status', 'ready')
    await expect(demonstration.locator('video')).toHaveJSProperty('muted', true)
    await expect(demonstration.locator('video')).toHaveJSProperty('loop', true)
    await expect(demonstration.locator('video')).toHaveJSProperty('videoWidth', width)
    await expect(demonstration.locator('video')).toHaveJSProperty('videoHeight', height)
    expect(await demonstration.locator('video').evaluate((video) => (video as HTMLVideoElement).duration)).toBeGreaterThan(3)
    await expect(page.getByTestId('demonstration-fallback')).toHaveCount(0)
  }
})

test('course state drives ACTIVE play intent, PAUSED pause, and course-end reset intent', async ({ page }) => {
  test.setTimeout(30_000)
  await page.goto('/?demo=1&course=1&fixture=synthetic')
  const demonstration = page.getByTestId('demonstration-panel')
  const video = demonstration.locator('video')

  await expect(demonstration).toHaveAttribute('data-demo-playback', 'playing', { timeout: 10_000 })
  await expect(video).toHaveJSProperty('paused', false)
  await page.getByRole('button', { name: '暂停训练' }).click()
  await expect(demonstration).toHaveAttribute('data-demo-playback', 'paused')
  await expect(video).toHaveJSProperty('paused', true)
  await page.getByRole('button', { name: '继续训练' }).first().click()
  await expect(demonstration).toHaveAttribute('data-demo-playback', 'playing')
  await expect(video).toHaveJSProperty('paused', false)

  await page.getByRole('button', { name: '结束训练' }).click()
  await page.getByRole('button', { name: '结束并保存' }).click()
  await expect(demonstration).toHaveAttribute('data-demo-playback', 'stopped')
  await expect(video).toHaveJSProperty('paused', true)
  await expect(video).toHaveJSProperty('currentTime', 0)
})

test('TRANSITION switches the demonstration source to the next course exercise', async ({ page }) => {
  test.setTimeout(25_000)
  await page.goto('/?demo=1&course=1&fast=1&fixture=synthetic')
  const demonstration = page.getByTestId('demonstration-panel')

  await expect(demonstration).toHaveAttribute('data-demo-exercise', 'overhead_raise', { timeout: 12_000 })
  await expect(demonstration).toHaveAttribute('data-demo-source', '/assets/coach/moves/overhead-raise.mp4')
  await expect(demonstration).toHaveAttribute('data-media-status', 'ready')
})
