import React, { useEffect, useState } from 'react'
import {
  ScatterChart, Scatter, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, ReferenceLine, Cell,
} from 'recharts'
import api from '../api'

function StatCard({ label, value, sub, icon, accentColor }) {
  return (
    <div className="stat-card" style={{ '--card-accent': accentColor }}>
      <div className="stat-icon">{icon}</div>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  )
}

function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div style={{
      background: '#1a1a2e', border: '1px solid rgba(79,142,247,0.3)',
      borderRadius: 8, padding: '12px 16px', fontSize: 12,
    }}>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>{d.name}</div>
      <div style={{ color: '#9099b7' }}>Attendance: <strong style={{ color: '#4f8ef7' }}>{d.attendance_pct}%</strong></div>
      <div style={{ color: '#9099b7' }}>Avg Marks: <strong style={{ color: '#00d4ff' }}>{d.avg_marks}</strong></div>
    </div>
  )
}

export default function Dashboard() {
  const [data, setData]       = useState(null)
  const [cgpaList, setCgpa]   = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState(null)

  useEffect(() => {
    Promise.all([
      api.get('/dashboard'),
      api.get('/cgpa').catch(() => ({ data: { data: [] } })),  // soft-fail if table missing
    ])
      .then(([r1, r2]) => {
        setData(r1.data.data)
        setCgpa(r2.data.data || [])
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  if (loading) return (
    <div className="loading-wrap">
      <div className="spinner" />
      <p>Loading dashboard …</p>
    </div>
  )

  if (error) return (
    <div className="error-state">
      <span>⚠️</span>
      <div>
        <strong>Failed to load dashboard</strong>
        <div style={{ fontSize: 12, marginTop: 4, opacity: 0.8 }}>{error}</div>
        <div style={{ fontSize: 11, marginTop: 8, color: '#9099b7' }}>Make sure the backend server is running on port 5000.</div>
      </div>
    </div>
  )

  const { total_students, avg_attendance, avg_marks, top_performer, low_attendance, low_marks, chart_data } = data

  // Compute avg CGPA across students
  const avgCgpa = cgpaList.length
    ? (cgpaList.reduce((s, r) => s + parseFloat(r.cgpa), 0) / cgpaList.length).toFixed(2)
    : null
  const topCgpa = cgpaList[0] || null

  // Determine at-risk students (both low attendance AND low marks)
  const atRiskIds = new Set(
    low_attendance.filter(la =>
      low_marks.find(lm => lm.student_id === la.student_id)
    ).map(s => s.student_id)
  )

  return (
    <>
      {/* ── STAT CARDS ── */}
      <div className="stat-grid">
        <StatCard
          label="Total Students"
          value={total_students}
          sub="Enrolled this semester"
          icon="🎓"
          accentColor="linear-gradient(90deg, #4f8ef7, #00d4ff)"
        />
        <StatCard
          label="Avg Attendance"
          value={`${avg_attendance}%`}
          sub={avg_attendance < 75 ? '⚠️ Below 75% threshold' : '✅ Above threshold'}
          icon="📅"
          accentColor={avg_attendance < 75
            ? 'linear-gradient(90deg, #ff5252, #ffab40)'
            : 'linear-gradient(90deg, #00e676, #00d4ff)'}
        />
        <StatCard
          label="Avg Marks"
          value={avg_marks}
          sub="Out of 100"
          icon="📝"
          accentColor="linear-gradient(90deg, #7c5cbf, #4f8ef7)"
        />
        {avgCgpa && (
          <StatCard
            label="Avg CGPA"
            value={avgCgpa}
            sub={topCgpa ? `🥇 ${topCgpa.name.split(' ')[0]}: ${topCgpa.cgpa}` : 'Out of 10'}
            icon="🧮"
            accentColor={
              parseFloat(avgCgpa) >= 8 ? 'linear-gradient(90deg,#00e676,#69f0ae)'
            : parseFloat(avgCgpa) >= 7 ? 'linear-gradient(90deg,#40c4ff,#4f8ef7)'
            : 'linear-gradient(90deg,#ffab40,#ff7043)'
            }
          />
        )}
        {top_performer && (
          <StatCard
            label="Top Performer"
            value={top_performer.name.split(' ')[0]}
            sub={`${top_performer.avg_marks} avg marks`}
            icon="🏆"
            accentColor="linear-gradient(90deg, #ffab40, #ff6f00)"
          />
        )}
      </div>

      {/* ── ALERTS ── */}
      <div className="alert-grid">
        <div className="alert-card danger">
          <div className="alert-header">
            <span>🚨</span>
            <h3 style={{ color: 'var(--accent-red)' }}>Low Attendance (&lt;75%)</h3>
            <span className="alert-count">{low_attendance.length}</span>
          </div>
          <div className="alert-list">
            {low_attendance.length === 0
              ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>All students meet the threshold ✅</div>
              : low_attendance.map(s => (
                <div key={s.student_id} className="alert-item">
                  <span className="name">{s.name}</span>
                  <span className="value red">{s.attendance_pct}%</span>
                </div>
              ))
            }
          </div>
        </div>

        <div className="alert-card warning">
          <div className="alert-header">
            <span>⚠️</span>
            <h3 style={{ color: 'var(--accent-orange)' }}>Low Marks (&lt;60)</h3>
            <span className="alert-count warning-badge">{low_marks.length}</span>
          </div>
          <div className="alert-list">
            {low_marks.length === 0
              ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>All students scoring above 60 ✅</div>
              : low_marks.map(s => (
                <div key={s.student_id} className="alert-item">
                  <span className="name">{s.name}</span>
                  <span className="value orange">{s.avg_marks} avg</span>
                </div>
              ))
            }
          </div>
        </div>
      </div>

      {/* ── CHART ── */}
      <div className="chart-card">
        <div className="chart-title">
          <span>📈</span> Attendance vs. Marks — Per Student
          <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-muted)', marginLeft: 8 }}>
            Red dots = at-risk students
          </span>
        </div>
        <ResponsiveContainer width="100%" height={300}>
          <ScatterChart margin={{ top: 5, right: 30, bottom: 20, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
            <XAxis
              dataKey="attendance_pct"
              name="Attendance %"
              type="number" domain={[0, 100]}
              tick={{ fill: '#9099b7', fontSize: 11 }}
              label={{ value: 'Attendance %', position: 'insideBottom', offset: -10, fill: '#5c6380', fontSize: 11 }}
            />
            <YAxis
              dataKey="avg_marks"
              name="Avg Marks"
              type="number" domain={[0, 100]}
              tick={{ fill: '#9099b7', fontSize: 11 }}
              label={{ value: 'Avg Marks', angle: -90, position: 'insideLeft', fill: '#5c6380', fontSize: 11 }}
            />
            <Tooltip content={<CustomTooltip />} cursor={{ stroke: 'rgba(79,142,247,0.3)' }} />
            <ReferenceLine x={75}  stroke="#ff5252" strokeDasharray="4 2" strokeWidth={1.5}
              label={{ value: '75%', fill: '#ff5252', fontSize: 10, position: 'top' }} />
            <ReferenceLine y={60}  stroke="#ffab40" strokeDasharray="4 2" strokeWidth={1.5}
              label={{ value: '60', fill: '#ffab40', fontSize: 10, position: 'right' }} />
            <Scatter data={chart_data} name="Students">
              {chart_data.map((entry) => (
                <Cell
                  key={entry.student_id}
                  fill={atRiskIds.has(entry.student_id) ? '#ff5252' : '#4f8ef7'}
                  opacity={0.85}
                />
              ))}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </>
  )
}
