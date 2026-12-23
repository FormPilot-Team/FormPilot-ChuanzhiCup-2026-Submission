import { Component, type ReactNode } from 'react'

/** A page file that no longer exists on the server: the site was updated while this tab was open, or the network failed. */
const MISSING_FILE = /dynamically imported module|module script failed|preload|Loading (CSS )?chunk/iu
const RELOADED = 'formpilot.page-reloaded'

interface Props { dark: boolean; children: ReactNode }

/**
 * One page that fails must not leave a white screen. A missing page file is fetched again once by reloading; anything
 * else shows what to do next. Records are untouched: they were saved before.
 */
export class PageBoundary extends Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: unknown) { return { error: error instanceof Error ? error : new Error(String(error)) } }

  componentDidCatch(error: unknown) {
    if (!MISSING_FILE.test(String(error))) return
    try {
      if (sessionStorage.getItem(RELOADED) === location.pathname) return
      sessionStorage.setItem(RELOADED, location.pathname)
      location.reload()
    } catch { /* without session storage a reload could repeat for ever */ }
  }

  componentDidMount() {
    // This page opened: the next missing file may reload again.
    if (!this.state.error) window.setTimeout(() => { if (!this.state.error) try { sessionStorage.removeItem(RELOADED) } catch { /* nothing to clear */ } }, 5000)
  }

  render() {
    if (!this.state.error) return this.props.children
    const { dark } = this.props
    return (
      <main role="alert" data-testid="page-error" className={`grid min-h-dvh place-items-center px-6 ${dark ? 'bg-[#0f1520] text-slate-100' : 'bg-[#f6f9fc] text-slate-900'}`}>
        <div className="grid max-w-md justify-items-center gap-5 text-center">
          <h1 className="text-3xl font-extrabold">这一页没有打开</h1>
          <p className={`text-lg leading-8 ${dark ? 'text-slate-300' : 'text-slate-600'}`}>训练记录都还在。重新打开一次，通常就好了。</p>
          <div className="flex flex-wrap justify-center gap-3">
            <button type="button" onClick={() => location.reload()} className="min-h-12 rounded-full bg-blue-600 px-7 text-lg font-bold text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500">重新打开</button>
            <a href="/" className={`grid min-h-12 place-items-center rounded-full px-7 text-lg font-bold ring-1 ${dark ? 'ring-white/25 hover:bg-white/10' : 'ring-slate-300 hover:bg-white'}`}>回首页</a>
          </div>
        </div>
      </main>
    )
  }
}
