import { useEffect, useState } from 'react'

type Status =
  | { state: 'loading' }
  | { state: 'ready'; version: string; platform: string; ping: string; tables: string[] }
  | { state: 'error'; message: string }

const NAV_ITEMS = ['Search', 'Results', 'Saved', 'Applications', 'Sources', 'Profile', 'Settings']

export function App(): React.JSX.Element {
  const [status, setStatus] = useState<Status>({ state: 'loading' })

  useEffect(() => {
    let cancelled = false
    async function load(): Promise<void> {
      const [info, ping, health] = await Promise.all([
        window.api.invoke('app:info'),
        window.api.invoke('app:ping', { message: 'hello' }),
        window.api.invoke('db:health')
      ])
      if (cancelled) return
      if (!info.ok || !ping.ok || !health.ok) {
        const error = [info, ping, health].find((r) => !r.ok)
        setStatus({ state: 'error', message: error && !error.ok ? error.error : 'Unknown error' })
        return
      }
      setStatus({
        state: 'ready',
        version: info.data.version,
        platform: info.data.platform,
        ping: ping.data.reply,
        tables: health.data.tables
      })
    }
    load().catch((err: unknown) => {
      if (!cancelled) setStatus({ state: 'error', message: String(err) })
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="flex h-full">
      <aside className="flex w-56 flex-col border-r border-slate-200 bg-white px-3 py-5">
        <div className="mb-6 px-3 text-lg font-semibold tracking-tight">Job Finder</div>
        <nav className="flex flex-col gap-1">
          {NAV_ITEMS.map((item) => (
            <span
              key={item}
              className="rounded-md px-3 py-2 text-sm text-slate-600 first:bg-slate-100 first:font-medium first:text-slate-900"
            >
              {item}
            </span>
          ))}
        </nav>
      </aside>
      <main className="flex-1 p-10">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome</h1>
        <p className="mt-2 text-sm text-slate-500">
          App skeleton. Screens arrive in the next phases.
        </p>
        <section
          className="mt-8 max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          data-testid="status-card"
        >
          <h2 className="text-sm font-medium text-slate-900">System check</h2>
          {status.state === 'loading' && <p className="mt-3 text-sm text-slate-500">Checking…</p>}
          {status.state === 'error' && (
            <p className="mt-3 text-sm text-red-600" data-testid="status-error">
              {status.message}
            </p>
          )}
          {status.state === 'ready' && (
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-slate-500">Version</dt>
              <dd data-testid="app-version">{status.version}</dd>
              <dt className="text-slate-500">Platform</dt>
              <dd>{status.platform}</dd>
              <dt className="text-slate-500">Background</dt>
              <dd data-testid="ping-reply">{status.ping}</dd>
              <dt className="text-slate-500">Database</dt>
              <dd data-testid="db-tables">{status.tables.join(', ')}</dd>
            </dl>
          )}
        </section>
      </main>
    </div>
  )
}
