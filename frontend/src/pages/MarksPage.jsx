import React, { useEffect, useState } from 'react'
import api from '../api'

const GRADE_COLOR = {
  S: '#00e676', A: '#69f0ae', B: '#40c4ff',
  C: '#ffab40', D: '#ff7043', E: '#ff5252', F: '#d50000',
}

function gradeColor(g) { return GRADE_COLOR[g] || '#9099b7' }

export default function MarksPage() {
  const [marks, setMarks]     = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState(null)
  const [search, setSearch]   = useState('')

  useEffect(() => {
    api.get('/marks')
      .then(r => setMarks(r.data.data))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  const filtered = marks.filter(m =>
    m.student_name.toLowerCase().includes(search.toLowerCase()) ||
    m.subject_name.toLowerCase().includes(search.toLowerCase())
  )

  if (loading) return <div className="loading-wrap"><div className="spinner" /><p>Loading marks…</p></div>
  if (error)   return <div className="error-state"><span>⚠️</span><div>{error}</div></div>

  const avg = marks.length ? (marks.reduce((s, m) => s + m.marks, 0) / marks.length).toFixed(1) : 0

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 12 }}>
          <span style={{ background: 'rgba(79,142,247,0.15)', color: 'var(--accent-blue)', padding: '4px 12px', borderRadius: 20, fontSize: 12, fontWeight: 700 }}>
            {filtered.length} records
          </span>
          <span style={{ background: 'rgba(0,214,255,0.1)', color: 'var(--accent-cyan)', padding: '4px 12px', borderRadius: 20, fontSize: 12, fontWeight: 700 }}>
            Overall Avg: {avg}
          </span>
        </div>
        <input
          className="nl-input"
          style={{ maxWidth: 280 }}
          placeholder="🔍  Search student / subject…"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>

      <div className="table-wrapper">
        <table>
          <thead>
            <tr>
              <th>Student</th>
              <th>Subject</th>
              <th>Marks</th>
              <th>Grade</th>
              <th>Progress</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0
              ? <tr><td colSpan={5} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>No results</td></tr>
              : filtered.map(m => {
                const gc = gradeColor(m.grade)
                return (
                  <tr key={m.marks_id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{m.student_name}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>ID: {m.student_id}</div>
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }}>{m.subject_name}</td>
                    <td style={{ fontWeight: 700, fontSize: 16 }}>{m.marks}</td>
                    <td>
                      <span style={{
                        background: `${gc}20`,
                        color: gc,
                        padding: '3px 12px', borderRadius: 20,
                        fontSize: 13, fontWeight: 800, letterSpacing: 1,
                      }}>
                        {m.grade}
                      </span>
                    </td>
                    <td style={{ minWidth: 120 }}>
                      <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: 4, height: 6, overflow: 'hidden' }}>
                        <div style={{
                          height: '100%', width: `${m.marks}%`,
                          background: `linear-gradient(90deg, ${gc}99, ${gc})`,
                          borderRadius: 4, transition: 'width 0.6s ease',
                        }} />
                      </div>
                    </td>
                  </tr>
                )
              })
            }
          </tbody>
        </table>
      </div>
    </>
  )
}
