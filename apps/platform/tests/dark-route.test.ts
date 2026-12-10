import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { isDarkRoute } from '../src/app/routes'

const bootTheme = readFileSync(new URL('../public/boot-theme.js', import.meta.url), 'utf8')

/** Runs public/boot-theme.js for one address and reports whether it painted the dark background. */
function bootDark(pathname: string, search = ''): boolean {
  const style: Record<string, string> = {}
  runInNewContext(bootTheme, { location: { pathname, search }, document: { documentElement: { style } } })
  return style.background === '#0f1520'
}

describe('dark pages before and after the app loads', () => {
  const cases: [string, string, boolean][] = [
    ['/', '', false],
    ['/', '?demo=1', true],
    ['/train', '', true],
    ['/routines', '', false],
    ['/routines/baduanjin', '', true],
    ['/routines/baduanjin/', '', true],
    ['/routines/baduanjin/train', '?form=bdj-1', true],
    ['/workshop/abc', '', false],
    ['/workshop/abc/train', '', true],
    ['/coach', '', false],
  ]
  it.each(cases)('%s%s → dark %s, same in boot-theme.js and isDarkRoute', (pathname, search, dark) => {
    expect(isDarkRoute(pathname, search)).toBe(dark)
    expect(bootDark(pathname, search)).toBe(dark)
  })
})
