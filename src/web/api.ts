import { useCallback, useEffect, useState } from 'react'

export const DEMO = import.meta.env.MODE === 'demo'
const send = import.meta.env.MODE === 'demo' ? async (p: string, i?: RequestInit) => (await import('./demo.ts')).demoFetch(p, i) : fetch

export class ApiError extends Error { constructor(public status: number, message: string) { super(message) } }
export async function api<T>(method: 'GET' | 'POST' | 'PATCH' | 'PUT', path: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData
  let res: Response
  try { res = await send(`/api${path}`, { method, headers: body && !form ? { 'content-type': 'application/json' } : undefined, body: body === undefined ? undefined : form ? body : JSON.stringify(body) }) }
  catch { throw new ApiError(0, 'The server cannot be reached. Check your connection and try again.') }
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    if (res.status === 401 && path !== '/login' && path !== '/me') window.dispatchEvent(new Event('signed-out'))
    throw new ApiError(res.status, (data as { error?: string } | null)?.error ?? 'The request failed')
  }
  return data as T
}

const listeners = new Set<() => void>()
/** Everything on screen reads again after a change, so no view can show a stale count. */
export const refresh = () => listeners.forEach((f) => f())
export function useData<T>(path: string | null) {
  const [state, set] = useState<{ path: string | null; data?: T; error?: string }>({ path })
  const load = useCallback(() => {
    if (!path) return
    api<T>('GET', path).then((data) => set({ path, data }), (e: Error) => set((s) => ({ path, data: s.path === path ? s.data : undefined, error: e.message })))
  }, [path])
  useEffect(() => { load(); listeners.add(load); return () => { listeners.delete(load) } }, [load])
  // Never show the last page's data under a new address
  return state.path === path ? state : { path, data: undefined, error: undefined }
}
