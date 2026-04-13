import React, { useEffect, useState } from 'react'
import api from '../api'

const DEPT_COLORS = {
  'Computer Science':     '#4f8ef7',
  'Information Technology': '#00d4ff',
}

export default function Students() {
  const [students, setStudents] = useState([])
  const [loading, setLoading]   = useState(true)
  const [error, setError]       = useState(null)
  const [search, setSearch]     = useState('')

  useEffect(() => {
    api.get('/students')
      .then(r => setStudents(r.data.data))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  const filtered = students.filter(s =>
    s.name.toLowerCase().includes(search.toLowerCase()) ||
    s.department.toLowerCase().includes(search.toLowerCase()) ||
    String(s.student_id).includes(search)
  )

  if (loading) return <div className="loading-wrap"><div className="spinner" /><p>Loading students…</p></div>
  if (error)   return <div className="error-state"><span>⚠️</span><div>{error}</div></div>

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div>
          <span style={{ background: 'rgba(79,142,247,0.15)', color: 'var(--accent-blue)', padding: '4px 12px', borderRadius: 20, fontSize: 12, fontWeight: 700 }}>
            {filtered.length} students
          </span>
        </div>
        <input
          className="nl-input"
          style={{ maxWidth: 280 }}
          placeholder="🔍  Search by name, ID, or department…"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>

      <div className="table-wrapper">
        <table>
          <thead>
            <tr>
              <th>Student ID</th>
              <th>Name</th>
              <th>Department</th>
              <th>Year</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0
              ? <tr><td colSpan={4} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>No results found</td></tr>
              : filtered.map(s => (
                <tr key={s.student_id}>
                  <td><span className="badge badge-info">#{s.student_id}</span></td>
                  <td style={{ fontWeight: 600 }}>{s.name}</td>
                  <td>
                    <span style={{
                      background: `${DEPT_COLORS[s.department] || '#9099b7'}18`,
                      color:       DEPT_COLORS[s.department] || '#9099b7',
                      padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 600,
                    }}>
                      {s.department}
                    </span>
                  </td>
                  <td>Year {s.year}</td>
                </tr>
              ))
            }
          </tbody>
        </table>
      </div>
    </>
  )
}
