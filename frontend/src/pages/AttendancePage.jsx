import React, { useEffect, useState } from 'react'
import api from '../api'

export default function AttendancePage() {
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState(null)
  const [filter, setFilter]   = useState('All')

  useEffect(() => {
    api.get('/attendance')
      .then(r => setRecords(r.data.data))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  const filtered = filter === 'All' ? records : records.filter(r => r.status === filter)

  const presentCount = records.filter(r => r.status === 'Present').length
  const absentCount  = records.filter(r => r.status === 'Absent').length

  if (loading) return <div className="loading-wrap"><div className="spinner" /><p>Loading attendance…</p></div>
  if (error)   return <div className="error-state"><span>⚠️</span><div>{error}</div></div>

  return (
    <>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 20, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8 }}>
          {['All', 'Present', 'Absent'].map(f => (
            <button
              key={f}
              className={`btn ${filter === f ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: '7px 16px', fontSize: 12 }}
              onClick={() => setFilter(f)}
            >
              {f}
            </button>
          ))}
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 12 }}>
          <span style={{ background: 'rgba(0,230,118,0.12)', color: 'var(--accent-green)', padding: '4px 12px', borderRadius: 20, fontSize: 12, fontWeight: 700 }}>
            ✅ {presentCount} Present
          </span>
          <span style={{ background: 'rgba(255,82,82,0.12)', color: 'var(--accent-red)', padding: '4px 12px', borderRadius: 20, fontSize: 12, fontWeight: 700 }}>
            ❌ {absentCount} Absent
          </span>
        </div>
      </div>

      <div className="table-wrapper">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Student</th>
              <th>Subject</th>
              <th>Date</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0
              ? <tr><td colSpan={5} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>No records</td></tr>
              : filtered.map(r => (
                <tr key={r.attendance_id}>
                  <td style={{ color: 'var(--text-muted)', fontSize: 11 }}>{r.attendance_id}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{r.student_name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>ID: {r.student_id}</div>
                  </td>
                  <td style={{ color: 'var(--text-secondary)' }}>{r.subject_name}</td>
                  <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.date?.slice(0, 10)}</td>
                  <td>
                    <span className={`badge ${r.status === 'Present' ? 'badge-present' : 'badge-absent'}`}>
                      {r.status === 'Present' ? '✅' : '❌'} {r.status}
                    </span>
                  </td>
                </tr>
              ))
            }
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 12, fontSize: 11, color: 'var(--text-muted)', textAlign: 'right' }}>
        Showing latest 200 records
      </div>
    </>
  )
}
