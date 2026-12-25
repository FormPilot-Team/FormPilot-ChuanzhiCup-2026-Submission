import { expect, test } from '@playwright/test'
import { COACH_MOVES } from '../../src/features/coach/moves'

// The key positions of the digital human coach in camera format, seen through the live pose pipeline (light model).
// Her portrait stills are measured by scripts/coach/anchors.py and judged in tests/reference-pose.test.ts.
const assets = (['lateral_raise', 'step_jack', 'squat'] as const).map((exercise) => ({ src: COACH_MOVES[exercise].key, exercise }))

for (const asset of assets) {
  test(`audits ${asset.src}`, async ({ page }) => {
    test.setTimeout(60_000)
    await page.addInitScript(({ src }) => {
      const fakeGetUserMedia = async () => {
        const image = new Image()
        image.src = src
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        const context = canvas.getContext('2d')
        window.setInterval(() => context?.drawImage(image, 0, 0), 33)
        return canvas.captureStream(30)
      }
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: fakeGetUserMedia })
    }, { src: asset.src })
    await page.goto(`/?debug=1&exercise=${asset.exercise}`)
    await page.getByRole('button', { name: '启用摄像头' }).click()
    await page.getByText(/摄像头已连接/).waitFor({ timeout: 30_000 })
    await page.waitForTimeout(2500)
    const values: Record<string, string> = await page.locator('aside dl > div').evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => {
      const label = node.querySelector('dt')?.textContent ?? ''
      const value = node.querySelector('dd')?.textContent ?? ''
      return [label, value]
    })))
    console.log(`REFERENCE_AUDIT ${asset.src} ${JSON.stringify(values)}`)
    // At the bottom of the squat her joined hands cover the chest and the thighs point at the camera: 0.76 in the light model.
    expect(Number.parseFloat(values['Pose confidence'])).toBeGreaterThanOrEqual(asset.exercise === 'squat' ? 0.7 : 0.85)
    if (asset.exercise === 'lateral_raise') {
      expect(Number.parseFloat(values['Torso lean'])).toBeLessThanOrEqual(5)
      for (const side of ['Left shoulder', 'Right shoulder']) {
        expect(Number.parseFloat(values[side])).toBeGreaterThanOrEqual(83)
        expect(Number.parseFloat(values[side])).toBeLessThanOrEqual(97)
      }
      expect(Number.parseFloat(values['Left elbow'])).toBeGreaterThanOrEqual(160)
      expect(Number.parseFloat(values['Right elbow'])).toBeGreaterThanOrEqual(160)
      expect(Number.parseFloat(values['Symmetry diff'])).toBeLessThanOrEqual(6)
    } else if (asset.exercise === 'step_jack') {
      expect(Number.parseFloat(values['Torso lean'])).toBeLessThanOrEqual(5)
      expect(Number.parseFloat(values['Mean arm angle'])).toBeGreaterThanOrEqual(135)
      expect(Number.parseFloat(values['Mean arm angle'])).toBeLessThanOrEqual(155)
      // About two shoulder widths; her hip points lie close together (features/referencePose/definitions.ts).
      expect(Number.parseFloat(values['Open ratio'])).toBeGreaterThanOrEqual(1.7)
      expect(Number.parseFloat(values['Open ratio'])).toBeLessThanOrEqual(3.8)
    } else {
      expect(Number.parseFloat(values['torsoLateralLean'])).toBeLessThanOrEqual(5)
      expect(Number.isFinite(Number.parseFloat(values['kneeSpreadRatio']))).toBe(true)
      expect(Number.parseFloat(values['kneeHeightDiff'])).toBeLessThanOrEqual(0.10)
      expect(Number.isFinite(Number.parseFloat(values['hipKneeSeparation']))).toBe(true)
    }
  })
}
