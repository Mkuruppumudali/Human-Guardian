import { useEffect, useState } from 'react'
import api from '../api'

export default function ReportsPanel() {
  const [weekly, setWeekly] = useState<Record<string, unknown> | null>(null)
  const [monthly, setMonthly] = useState<Record<string, unknown> | null>(null)

  useEffect(() => {
    Promise.all([api.getWeeklyReport(), api.getMonthlyReport()])
      .then(([w, m]) => {
        setWeekly(w)
        setMonthly(m)
      })
      .catch(() => {})
  }, [])

  function downloadMarkdown(name: string, md: string) {
    const blob = new Blob([md], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    URL.revokeObjectURL(url)
  }

  function printReport(title: string, md: string) {
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
      <style>body{font-family:Segoe UI,sans-serif;padding:24px;max-width:720px;margin:auto;color:#111}
      pre{white-space:pre-wrap;font-size:13px;line-height:1.6}</style></head><body>
      <pre>${esc(md)}</pre></body></html>`
    const blob = new Blob([html], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    const w = window.open(url, '_blank', 'width=800,height=900')
    if (!w) { URL.revokeObjectURL(url); return }
    w.addEventListener('load', () => {
      w.focus()
      w.print()
      URL.revokeObjectURL(url)
    })
  }

  const weeklyMd = String(weekly?.markdown ?? '')
  const monthlyMd = String(monthly?.markdown ?? '')

  return (
    <article className="panel panel--wide">
      <div className="panel__header">
        <div>
          <p className="eyebrow">Reports</p>
          <h3>Weekly and monthly wellness summaries</h3>
        </div>
        <span className="pill">Export as Markdown (print to PDF)</span>
      </div>
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: '1fr 1fr' }}>
        <section className="privacy-box">
          <h4 style={{ margin: '0 0 8px' }}>Weekly</h4>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, maxHeight: 280, overflow: 'auto', margin: 0 }}>
            {weeklyMd || 'Loading…'}
          </pre>
          {weeklyMd ? (
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button type="button" className="btn-primary" onClick={() => downloadMarkdown('weekly-wellness-report.md', weeklyMd)}>
                Download .md
              </button>
              <button type="button" className="btn-ghost" onClick={() => printReport('Weekly Wellness Report', weeklyMd)}>
                Print / Save as PDF
              </button>
            </div>
          ) : null}
        </section>
        <section className="privacy-box">
          <h4 style={{ margin: '0 0 8px' }}>Monthly</h4>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, maxHeight: 280, overflow: 'auto', margin: 0 }}>
            {monthlyMd || 'Loading…'}
          </pre>
          {monthlyMd ? (
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button type="button" className="btn-primary" onClick={() => downloadMarkdown('monthly-wellness-report.md', monthlyMd)}>
                Download .md
              </button>
              <button type="button" className="btn-ghost" onClick={() => printReport('Monthly Wellness Report', monthlyMd)}>
                Print / Save as PDF
              </button>
            </div>
          ) : null}
        </section>
      </div>
    </article>
  )
}
