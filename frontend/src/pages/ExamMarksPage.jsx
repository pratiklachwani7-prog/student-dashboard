import React, { useEffect, useState } from 'react'
import api from '../api'

// Grade colour mapping
const GRADE_COLOR = {
  S: '#00e676', A: '#69f0ae', B: '#40c4ff',
  C: '#ffab40', D: '#ff7043', E: '#ff5252', F: '#d50000',
}

// CGPA → colour
function cgpaColor(cgpa) {
  if (cgpa >= 9) return '#00e676'
  if (cgpa >= 8) return '#69f0ae'
  if (cgpa >= 7) return '#40c4ff'
  if (cgpa >= 6) return '#ffab40'
  return '#ff5252'
}

function GradeBadge({ grade }) {
  const color = GRADE_COLOR[grade] || '#9099b7'
  return (
    <span style={{
      background: `${color}22`, color,
      padding: '3px 12px', borderRadius: 20,
      fontSize: 13, fontWeight: 800, letterSpacing: 1,
    }}>
      {grade}
    </span>
  )
}

function ProgressBar({ value, max, color }) {
  const pct = Math.min(100, (value / max) * 100)
  return (
    <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: 4, height: 6, minWidth: 60, overflow: 'hidden' }}>
      <div style={{
        height: '100%', width: `${pct}%`,
        background: color || '#4f8ef7',
        borderRadius: 4, transition: 'width 0.5s ease',
      }} />
    </div>
  )
}

export default function ExamMarksPage() {
  const [examData, setExamData] = useState([])
  const [cgpaData, setCgpaData] = useState([])
  const [loading, setLoading]   = useState(true)
  const [error, setError]       = useState(null)
  const [search, setSearch]     = useState('')
  const [tab, setTab]           = useState('exam') // 'exam' | 'cgpa'

  useEffect(() => {
    Promise.all([api.get('/exammarks'), api.get('/cgpa')])
      .then(([r1, r2]) => {
        setExamData(r1.data.data)
        setCgpaData(r2.data.data)
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  if (loading) return <div className="loading-wrap"><div className="spinner" /><p>Loading exam marks…</p></div>
  if (error)   return <div className="error-state"><span>⚠️</span><div>{error}</div></div>

  const filteredExam = examData.filter(r =>
    r.student_name.toLowerCase().includes(search.toLowerCase()) ||
    r.subject_name.toLowerCase().includes(search.toLowerCase()) ||
    String(r.student_id).includes(search)
  )

  const filteredCgpa = cgpaData.filter(r =>
    r.name.toLowerCase().includes(search.toLowerCase()) ||
    String(r.student_id).includes(search)
  )

  // Summary stats
  const avgCgpa = cgpaData.length
    ? (cgpaData.reduce((s, r) => s + parseFloat(r.cgpa), 0) / cgpaData.length).toFixed(2)
    : 0
  const topCgpa = cgpaData[0] || null

  return (
    <>
      {/* ── Summary Chips ── */}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 20 }}>
        <div className="stat-card" style={{ '--card-accent': 'linear-gradient(90deg,#4f8ef7,#00d4ff)', flex: 1, minWidth: 140 }}>
          <div className="stat-label">Avg CGPA</div>
          <div className="stat-value" style={{ color: cgpaColor(avgCgpa) }}>{avgCgpa}</div>
          <div className="stat-sub">Across all students</div>
        </div>
        {topCgpa && (
          <div className="stat-card" style={{ '--card-accent': 'linear-gradient(90deg,#ffab40,#ff6f00)', flex: 1, minWidth: 140 }}>
            <div className="stat-label">Top CGPA</div>
            <div className="stat-value" style={{ color: '#ffab40' }}>{topCgpa.cgpa}</div>
            <div className="stat-sub">{topCgpa.name}</div>
          </div>
        )}
        <div className="stat-card" style={{ '--card-accent': 'linear-gradient(90deg,#7c5cbf,#4f8ef7)', flex: 1, minWidth: 140 }}>
          <div className="stat-label">Exam Records</div>
          <div className="stat-value">{examData.length}</div>
          <div className="stat-sub">CAT1 + CAT2 + FAT + Internal</div>
        </div>
      </div>

      {/* ── Tabs ── */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
        <button
          className={`btn ${tab === 'exam' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setTab('exam')}
        >📋 Exam Breakdown</button>
        <button
          className={`btn ${tab === 'cgpa' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setTab('cgpa')}
        >🎓 CGPA Report</button>
        <div style={{ marginLeft: 'auto' }}>
          <input
            className="nl-input"
            style={{ maxWidth: 260, height: 38 }}
            placeholder="🔍 Search student / subject…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* ── Exam Breakdown Tab ── */}
      {tab === 'exam' && (
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Subject</th>
                <th>CAT1 <span style={{opacity:.5,fontSize:10}}>/30</span></th>
                <th>CAT2 <span style={{opacity:.5,fontSize:10}}>/30</span></th>
                <th>FAT <span style={{opacity:.5,fontSize:10}}>/100</span></th>
                <th>Internal <span style={{opacity:.5,fontSize:10}}>/40</span></th>
                <th>Total</th>
                <th>Grade</th>
                <th>Grade Pts</th>
              </tr>
            </thead>
            <tbody>
              {filteredExam.length === 0
                ? <tr><td colSpan={9} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>No results</td></tr>
                : filteredExam.map((r, i) => {
                  const totalColor = GRADE_COLOR[r.grade] || '#9099b7'
                  return (
                    <tr key={i}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{r.student_name}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>ID: {r.student_id}</div>
                      </td>
                      <td style={{ color: 'var(--text-secondary)', fontSize: 12 }}>{r.subject_name}</td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{r.cat1}</div>
                        <ProgressBar value={r.cat1} max={30} color="#4f8ef7" />
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{r.cat2}</div>
                        <ProgressBar value={r.cat2} max={30} color="#7c5cbf" />
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{r.fat}</div>
                        <ProgressBar value={r.fat} max={100} color="#00d4ff" />
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{r.internal}</div>
                        <ProgressBar value={r.internal} max={40} color="#00e676" />
                      </td>
                      <td>
                        <span style={{ fontWeight: 800, fontSize: 16, color: totalColor }}>{r.total_marks}</span>
                        <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>/200</div>
                      </td>
                      <td><GradeBadge grade={r.grade} /></td>
                      <td>
                        <span style={{
                          fontWeight: 800, fontSize: 15,
                          color: r.grade_pts >= 8 ? '#00e676' : r.grade_pts >= 6 ? '#40c4ff' : '#ff5252'
                        }}>
                          {r.grade_pts}
                        </span>
                      </td>
                    </tr>
                  )
                })
              }
            </tbody>
          </table>
        </div>
      )}

      {/* ── CGPA Tab ── */}
      {tab === 'cgpa' && (
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Student</th>
                <th>Department</th>
                <th>Year</th>
                <th>CGPA</th>
                <th>CGPA Bar</th>
                <th>Classification</th>
              </tr>
            </thead>
            <tbody>
              {filteredCgpa.length === 0
                ? <tr><td colSpan={7} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>No results</td></tr>
                : filteredCgpa.map((r, i) => {
                  const color = cgpaColor(parseFloat(r.cgpa))
                  const classification =
                    r.cgpa >= 9 ? 'Outstanding' :
                    r.cgpa >= 8 ? 'Excellent' :
                    r.cgpa >= 7 ? 'Good' :
                    r.cgpa >= 6 ? 'Average' : 'Below Average'

                  return (
                    <tr key={r.student_id} style={parseFloat(r.cgpa) < 5 ? { backgroundColor: 'rgba(255,82,82,0.05)' } : {}}>
                      <td>
                        <span style={{
                          background: i < 3 ? 'rgba(255,171,64,0.15)' : 'rgba(255,255,255,0.04)',
                          color: i < 3 ? '#ffab40' : 'var(--text-muted)',
                          padding: '2px 10px', borderRadius: 20, fontSize: 12, fontWeight: 700,
                        }}>
                          {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`}
                        </span>
                      </td>
                      <td style={{ fontWeight: 600 }}>{r.name}</td>
                      <td>
                        <span style={{
                          background: 'rgba(79,142,247,0.1)', color: '#4f8ef7',
                          padding: '2px 8px', borderRadius: 12, fontSize: 11, fontWeight: 600,
                        }}>
                          {r.department}
                        </span>
                      </td>
                      <td style={{ color: 'var(--text-secondary)' }}>Year {r.year}</td>
                      <td>
                        <span style={{ fontWeight: 800, fontSize: 18, color }}>{r.cgpa}</span>
                        <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 2 }}>/10</span>
                      </td>
                      <td style={{ minWidth: 120 }}>
                        <ProgressBar value={parseFloat(r.cgpa)} max={10} color={color} />
                        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>
                          {(parseFloat(r.cgpa) * 10).toFixed(0)}%
                        </div>
                      </td>
                      <td>
                        <span style={{
                          background: `${color}18`, color,
                          padding: '3px 10px', borderRadius: 20,
                          fontSize: 11, fontWeight: 600,
                        }}>
                          {classification}
                        </span>
                      </td>
                    </tr>
                  )
                })
              }
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
