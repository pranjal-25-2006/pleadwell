import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

function useWidth() {
  const ref = useRef<HTMLDivElement>(null), [w, set] = useState(0)
  useLayoutEffect(() => { const el = ref.current!; const ro = new ResizeObserver(() => set(el.clientWidth)); ro.observe(el); set(el.clientWidth); return () => ro.disconnect() }, [])
  return [ref, w] as const
}
/** Round ticks: 0, 2, 4 rather than 0, 1.7, 3.4. */
function ticks(max: number, n = 4, whole = false) {
  const raw = Math.max(max, 1) / n, mag = 10 ** Math.floor(Math.log10(raw))
  let step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw)!
  if (whole) step = Math.max(1, Math.ceil(step))
  return Array.from({ length: Math.ceil(Math.max(max, 1) / step) + 1 }, (_, i) => i * step)
}
export const monthName = (m: string, long = false) => new Intl.DateTimeFormat('en-GB', { month: long ? 'long' : 'short', ...(long ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(m + '-01T00:00:00Z'))

export function Card({ title, sub, side, children, className = '', table }: { title: string; sub?: ReactNode; side?: ReactNode; children: ReactNode; className?: string; table?: { head: string[]; rows: (string | number)[][] } }) {
  const [asTable, set] = useState(false)
  return <section className={`card ${className}`}><div className="ch"><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div><div className="cs">{side}{table && <button className="quiet" aria-pressed={asTable} onClick={() => set(!asTable)}>{asTable ? 'Chart' : 'Table'}</button>}</div></div>
    {asTable && table ? <div className="scroll"><table className="plain"><thead><tr>{table.head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div> : children}</section>
}
export const Legend = ({ items }: { items: [string, string][] }) => <ul className="legend">{items.map(([l, c]) => <li key={l}><i style={{ background: c }} />{l}</li>)}</ul>

interface Series { name: string; color: string; values: number[] }
interface PlotProps { labels: string[]; long: string[]; series: Series[]; format: (n: number) => string; label: string; whole?: boolean; height?: number }
const M = { t: 14, r: 8, b: 26 }
function useTip(n: number) {
  const [at, set] = useState<number | null>(null)
  const keys = (e: React.KeyboardEvent) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); set((x) => Math.min(n - 1, Math.max(0, (x ?? (d > 0 ? -1 : n)) + d))) } if (e.key === 'Escape') set(null) }
  return { at, set, bind: { tabIndex: 0, onKeyDown: keys, onBlur: () => set(null), onPointerLeave: () => set(null) } }
}
const Tip = ({ x, w, title, rows }: { x: number; w: number; title: string; rows: [string, string, string][] }) => <div className="tip" style={{ left: Math.min(Math.max(x, 80), w - 80) }}><b>{title}</b>{rows.map(([n, v, c]) => <span key={n}><i style={{ background: c }} />{n}<em>{v}</em></span>)}</div>

export function Columns({ labels, long, series, format, label, whole, height = 230 }: PlotProps) {
  const [ref, w] = useWidth(), tip = useTip(labels.length)
  const ys = ticks(Math.max(...series.flatMap((s) => s.values)), 4, whole), top = ys.at(-1)!, L = 12 + Math.max(...ys.map((v) => format(v).length)) * 7
  const y = (v: number) => M.t + (height - M.t - M.b) * (1 - v / top), band = Math.max(0, w - L - M.r) / labels.length
  const bw = Math.min(22, (band * 0.66 - 2 * (series.length - 1)) / series.length), group = bw * series.length + 2 * (series.length - 1)
  const every = band < 34 ? 2 : 1
  return <div className="plot" ref={ref} {...tip.bind} role="group" aria-label={`${label}. Use the arrow keys to read each month.`}>{w > 0 && <svg width={w} height={height} role="img" aria-label={label}>
    {ys.map((v) => <g key={v}><line x1={L} x2={w - M.r} y1={y(v)} y2={y(v)} className="rule-y" /><text x={L - 8} y={y(v) + 4} textAnchor="end">{format(v)}</text></g>)}
    {labels.map((l, i) => { const x0 = L + band * i + (band - group) / 2; return <g key={i}>
      {tip.at === i && <rect x={L + band * i + 2} y={M.t} width={band - 4} height={height - M.t - M.b} className="hover" rx={4} />}
      {series.map((s, k) => { const v = s.values[i]!, h = y(0) - y(v), x = x0 + k * (bw + 2), r = Math.min(4, h); return h > 0 && <path key={s.name} fill={s.color} d={`M${x},${y(0)}v${-(h - r)}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}v${h - r}z`} /> })}
      {(labels.length - 1 - i) % every === 0 && <text x={L + band * (i + 0.5)} y={height - 8} textAnchor="middle">{l}</text>}
      <rect x={L + band * i} y={0} width={band} height={height} fill="transparent" onPointerEnter={() => tip.set(i)} onPointerDown={() => tip.set(i)} /></g> })}
  </svg>}{tip.at !== null && w > 0 && <Tip x={L + band * (tip.at + 0.5)} w={w} title={long[tip.at]!} rows={series.map((s) => [s.name, format(s.values[tip.at!]!), s.color])} />}</div>
}

export function Area({ labels, long, series, format, label, height = 230 }: PlotProps) {
  const [ref, w] = useWidth(), tip = useTip(labels.length), s = series[0]!
  const ys = ticks(Math.max(...s.values)), top = ys.at(-1)!, L = 12 + Math.max(...ys.map((v) => format(v).length)) * 7
  const y = (v: number) => M.t + (height - M.t - M.b) * (1 - v / top), step = (w - L - 22) / Math.max(1, labels.length - 1), x = (i: number) => L + 6 + step * i
  const line = s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(''), last = s.values.length - 1, every = step < 34 ? 2 : 1
  return <div className="plot" ref={ref} {...tip.bind} role="group" aria-label={`${label}. Use the arrow keys to read each month.`}>{w > 0 && <svg width={w} height={height} role="img" aria-label={label} onPointerMove={(e) => tip.set(Math.min(last, Math.max(0, Math.round((e.clientX - e.currentTarget.getBoundingClientRect().left - L - 6) / step))))}>
    {ys.map((v) => <g key={v}><line x1={L} x2={w - M.r} y1={y(v)} y2={y(v)} className="rule-y" /><text x={L - 8} y={y(v) + 4} textAnchor="end">{format(v)}</text></g>)}
    {labels.map((l, i) => (last - i) % every === 0 && <text key={i} x={x(i)} y={height - 8} textAnchor={i === last ? 'end' : i === 0 ? 'start' : 'middle'} dx={i === last ? 12 : 0}>{l}</text>)}
    <path d={`${line}L${x(last)},${y(0)}L${x(0)},${y(0)}Z`} fill={s.color} opacity={0.1} /><path d={line} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    {tip.at !== null && <line x1={x(tip.at)} x2={x(tip.at)} y1={M.t} y2={y(0)} className="cross" />}
    <circle cx={x(tip.at ?? last)} cy={y(s.values[tip.at ?? last]!)} r={5} fill={s.color} className="ring" />
  </svg>}{tip.at !== null && w > 0 && <Tip x={x(tip.at)} w={w} title={long[tip.at]!} rows={[[s.name, format(s.values[tip.at]!), s.color]]} />}</div>
}

export function Donut({ parts, unit }: { parts: { name: string; n: number; color: string }[]; unit: string }) {
  const [on, set] = useState<string | null>(null)
  const total = parts.reduce((s, p) => s + p.n, 0), R = 58, C = 2 * Math.PI * R, live = parts.filter((p) => p.n), cur = parts.find((p) => p.name === on)
  let at = 0
  return <div className="donut"><svg viewBox="0 0 160 160" role="img" aria-label={parts.map((p) => `${p.name} ${p.n}`).join(', ')}><g transform="rotate(-90 80 80)">{live.map((p) => { const len = (C * p.n) / total, gap = live.length > 1 ? 2.5 : 0, el = <circle key={p.name} cx={80} cy={80} r={R} fill="none" stroke={p.color} strokeWidth={on === p.name ? 25 : 21} strokeDasharray={`${Math.max(0.5, len - gap)} ${C}`} strokeDashoffset={-at} onPointerEnter={() => set(p.name)} onPointerLeave={() => set(null)} />; at += len; return el })}</g>
    <text x={80} y={82} textAnchor="middle" className="big">{cur ? cur.n : total}</text><text x={80} y={100} textAnchor="middle">{cur ? cur.name : unit}</text></svg>
    <ul>{parts.map((p) => <li key={p.name} className={on === p.name ? 'on' : ''} onPointerEnter={() => set(p.name)} onPointerLeave={() => set(null)}><i style={{ background: p.color }} /><span>{p.name}</span><b>{p.n}</b><em>{total ? Math.round((p.n / total) * 100) : 0}%</em></li>)}</ul></div>
}

export const Bars = ({ rows, color }: { rows: { name: string; n: number; show: string }[]; color: string }) => { const max = Math.max(1, ...rows.map((r) => r.n)); return <ul className="bars">{rows.map((r) => <li key={r.name}><span>{r.name}</span><div><i style={{ width: `${(r.n / max) * 100}%`, background: color }} /></div><b>{r.show}</b></li>)}</ul> }
export const Stack = ({ rows }: { rows: { name: string; parts: { name: string; n: number; color: string }[] }[] }) => { const max = Math.max(1, ...rows.map((r) => r.parts.reduce((s, p) => s + p.n, 0))); return <ul className="bars">{rows.map((r) => { const sum = r.parts.reduce((s, p) => s + p.n, 0); return <li key={r.name} title={r.parts.map((p) => `${p.name}: ${p.n}`).join(', ')}><span>{r.name}</span><div className="seg">{r.parts.filter((p) => p.n).map((p) => <i key={p.name} style={{ width: `${(p.n / max) * 100}%`, background: p.color }} />)}</div><b>{sum}</b></li> })}</ul> }
export function Spark({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(1, ...values), n = values.length - 1
  return <svg className="spark" viewBox="0 0 72 24" preserveAspectRatio="none" aria-hidden="true"><path d={values.map((v, i) => `${i ? 'L' : 'M'}${(i / n) * 70 + 1},${22 - (v / max) * 19}`).join('')} fill="none" stroke={color} strokeWidth={1.75} vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></svg>
}
