import {
  COACH_PATH,
  GAMES_PATH,
  HOME_PATH,
  ME_PATH,
  ROUTINES_PATH,
  TODAY_PATH,
  TRAINING_CENTER_PATH,
  isTrainingRoute,
} from '../../app/routes'

const ALLOWED_EXACT_PATHS = new Set<string>([
  HOME_PATH,
  '/index.html',
  TODAY_PATH,
  TRAINING_CENTER_PATH,
  ROUTINES_PATH,
  GAMES_PATH,
  COACH_PATH,
  ME_PATH,
])

function normalizePathname(pathname: string): string {
  if (!pathname) return '/'
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
}

/**
 * Explicit whitelist of browsing pages where site-wide Air UI is allowed to run.
 * Every page with its own camera / pose / hand recognition pipeline (/train, /smart-training,
 * /routines/:id, /routines/:id/train, /workshop/*, legacy /?demo=... training links, and game iframes)
 * is strictly excluded so two camera pipelines can never run simultaneously.
 */
export function isAirUiEligiblePath(pathname: string, search = ''): boolean {
  const normalized = normalizePathname(pathname)
  if (isTrainingRoute(normalized, search)) return false
  return ALLOWED_EXACT_PATHS.has(normalized)
}

export function isAirUiEligibleHref(href: string, origin?: string): boolean {
  try {
    const base = origin ?? (typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1')
    const url = new URL(href, base)
    if (url.origin !== base) return false
    return isAirUiEligiblePath(url.pathname, url.search)
  } catch {
    return false
  }
}
