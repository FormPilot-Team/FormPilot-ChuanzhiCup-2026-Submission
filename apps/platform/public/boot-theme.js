/*
 * Paints the page background before the app loads, so a page change never flashes white. Training pages (camera
 * running) and the routine detail pages (dark since PR #85) are dark; every other page is light. Keep the path rules in step with src/app/routes.ts (isDarkRoute).
 */
;(function () {
  var p = location.pathname.replace(/\/+$/, '') || '/'
  var dark = p === '/train' || p === '/today/check' || /^\/lessons\/[a-z0-9-]+$/.test(p) || /^\/routines\/[^/]+(\/train)?$/.test(p) || /^\/workshop\/[^/]+\/train$/.test(p) ||
    (p === '/' && /[?&](demo|course|debug|fast|exercise|fixture|coachFixture)(=|&|$)/.test(location.search))
  var root = document.documentElement
  root.style.background = dark ? '#0f1520' : '#f6f9fc'
  root.style.colorScheme = dark ? 'dark' : 'light'
})()
