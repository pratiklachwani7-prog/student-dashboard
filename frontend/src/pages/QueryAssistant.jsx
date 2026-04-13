import React, { useEffect, useState, useCallback } from 'react'
import api from '../api'
import { useToast } from '../ToastContext'

/* ── Syntax-highlight SQL ── */
function HighlightSQL({ sql }) {
  if (!sql) return null
  const keywords = ['SELECT','FROM','WHERE','JOIN','LEFT','INNER','GROUP BY','ORDER BY','HAVING',
    'AS','ON','AND','OR','IN','NOT','COUNT','AVG','MIN','MAX','SUM','DISTINCT','CASE','WHEN','THEN','END',
    'LIMIT','BY','INT','DESC','ASC','NULL','IS']
  let out = sql
  keywords.forEach(kw => {
    out = out.replace(new RegExp(`\\b(${kw})\\b`, 'g'), `<span class="sql-keyword">${kw}</span>`)
  })
  return <pre className="sql-code" dangerouslySetInnerHTML={{ __html: out }} />
}

/* ── Grade colour map ── */
const GRADE_COLOR = { S:'#00e676', A:'#69f0ae', B:'#40c4ff', C:'#ffab40', D:'#ff7043', E:'#ff5252', F:'#d50000' }

/* ── Results Table ── */
function ResultTable({ rows }) {
  if (!rows || rows.length === 0)
    return <div className="empty-state"><div className="icon">📭</div><h4>No Results</h4><p>The query returned 0 rows.</p></div>

  // Filter out internal _parsed-style keys starting with _
  const cols = Object.keys(rows[0]).filter(c => !c.startsWith('_'))

  const isAtRisk = row =>
    ((row.attendance_pct !== undefined && parseFloat(row.attendance_pct) < 75) ||
     (row.attendance_percentage !== undefined && parseFloat(row.attendance_percentage) < 75)) &&
    (row.avg_marks !== undefined && parseFloat(row.avg_marks) < 60)

  const renderCell = (c, val) => {
    if (val === null || val === undefined)
      return <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>—</span>

    /* Attendance % */
    if (c === 'attendance_pct' || c === 'attendance_percentage') {
      const pct = parseFloat(val).toFixed(1)
      const ok  = pct >= 75
      return <span className={`badge ${ok ? 'badge-safe' : 'badge-risk'}`}>{ok ? '✅' : '⚠️'} {pct}%</span>
    }

    /* Attendance status label */
    if (c === 'attendance_status') {
      const colors = { Regular: '#00e676', Low: '#ffab40', Critical: '#ff5252' }
      return (
        <span style={{ background: `${colors[val] || '#9099b7'}22`, color: colors[val] || '#9099b7',
          padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700 }}>
          {val}
        </span>
      )
    }

    /* Grade badge */
    if (c === 'grade' || c === 'class_grade') {
      const color = GRADE_COLOR[val] || '#9099b7'
      return (
        <span style={{ background: `${color}22`, color, padding: '3px 12px',
          borderRadius: 20, fontSize: 13, fontWeight: 800, letterSpacing: 1 }}>
          {val}
        </span>
      )
    }

    /* Marks columns */
    if (['avg_marks','marks','marks_in_subject','min_marks','max_marks'].includes(c)) {
      const num = parseFloat(val)
      const color = num >= 90 ? '#00e676' : num >= 75 ? '#69f0ae'
                  : num >= 60 ? '#40c4ff' : num >= 40 ? '#ffab40' : '#ff5252'
      return <span style={{ fontWeight: 700, fontSize: 14, color }}>{parseFloat(val).toFixed(1)}</span>
    }

    /* Status (Present/Absent) */
    if (c === 'status')
      return <span className={`badge ${val === 'Present' ? 'badge-present' : 'badge-absent'}`}>{val}</span>

    /* present_count / total_classes — show as fraction */
    if (c === 'present_count' || c === 'total_classes')
      return <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{val}</span>

    /* Date */
    if (c === 'date') return <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{String(val).slice(0,10)}</span>

    /* student_count (grade distribution) */
    if (c === 'student_count')
      return <span style={{ fontWeight: 700, fontSize: 14 }}>{val}</span>

    return String(val)
  }

  return (
    <div className="table-wrapper">
      <table>
        <thead>
          <tr>
            {cols.map(c => <th key={c}>{c.replaceAll('_', ' ').toUpperCase()}</th>)}
            {rows.some(r => isAtRisk(r)) && <th>STATUS</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className={isAtRisk(row) ? 'at-risk' : ''}>
              {cols.map(c => <td key={c}>{renderCell(c, row[c])}</td>)}
              {isAtRisk(row)
                ? <td><span className="badge badge-risk">⛔ At-Risk</span></td>
                : rows.some(r => isAtRisk(r)) ? <td>—</td> : null
              }
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/* ── Main Page ── */
export default function QueryAssistant() {
  const toast = useToast()

  /* Prebuilt catalogue */
  const [catalogue, setCatalogue] = useState([])

  /* NL state */
  const [nlText,     setNlText]     = useState('')
  const [nlLoading,  setNlLoading]  = useState(false)

  /* Pending query (SQL + explanation + label) – awaiting confirmation */
  const [pendingQuery, setPendingQuery] = useState(null)
  const [activePrebuilt, setActivePrebuilt] = useState(null)

  /* Result */
  const [result,    setResult]    = useState(null)
  const [execLoading, setExecLoading] = useState(false)

  useEffect(() => {
    api.get('/queries/prebuilt')
      .then(r => setCatalogue(r.data.data))
      .catch(() => {})
  }, [])

  /* ── Translate NL → SQL ── */
  const handleNL = useCallback(async () => {
    if (!nlText.trim()) return
    setNlLoading(true)
    setPendingQuery(null)
    setResult(null)
    setActivePrebuilt(null)
    try {
      const r = await api.post('/queries/nl', { text: nlText })
      if (r.data.success) {
        setPendingQuery({ ...r.data.data, source: 'nl' })
        toast('Query generated! Review and confirm below.', 'info')
      } else {
        toast(r.data.error, 'error')
      }
    } catch (e) {
      toast('Failed to process query.', 'error')
    } finally {
      setNlLoading(false)
    }
  }, [nlText, toast])

  /* ── Select prebuilt ── */
  const handlePrebuilt = useCallback((q) => {
    setPendingQuery({ sql: q.sql, explanation: q.explanation, label: q.label, source: 'prebuilt', queryId: q.id })
    setActivePrebuilt(q.id)
    setResult(null)
  }, [])

  /* ── Execute confirmed query ── */
  const handleExecute = useCallback(async () => {
    if (!pendingQuery) return
    setExecLoading(true)
    setResult(null)
    try {
      const payload = pendingQuery.queryId
        ? { queryId: pendingQuery.queryId }
        : { customSql: pendingQuery.sql }

      const r = await api.post('/queries/execute', payload)
      if (r.data.success) {
        setResult(r.data.data)
        toast(`✅ Query ran successfully — ${r.data.data.rowCount} row(s) returned.`, 'success')
      } else {
        toast(r.data.error, 'error')
      }
    } catch (e) {
      // Show the ACTUAL SQL error from backend, not a generic message
      const msg = e?.response?.data?.error || e?.message || 'Query execution failed'
      toast(`❌ ${msg}`, 'error')
    } finally {
      setExecLoading(false)
    }
  }, [pendingQuery, toast])

  return (
    <div className="qa-container">

      {/* ── Natural Language Input ── */}
      <div className="nl-box">
        <h3>🤖 Natural Language Query</h3>
        <p>Describe what you want in plain English and the system will generate the SQL query.</p>
        <div className="nl-input-row">
          <input
            id="nl-query-input"
            className="nl-input"
            placeholder="e.g. students scoring above 90 in OS · top 5 students · CGPA above 8 · CAT1 below 10…"
            value={nlText}
            onChange={e => setNlText(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleNL()}
          />
          <button
            id="nl-generate-btn"
            className="btn btn-primary"
            onClick={handleNL}
            disabled={nlLoading || !nlText.trim()}
          >
            {nlLoading ? <><div className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} /> Thinking…</> : '⚡ Generate SQL'}
          </button>
        </div>
        <div style={{ marginTop: 12, fontSize: 11, color: 'var(--text-muted)', lineHeight: 2 }}>
          <strong style={{ color: 'var(--text-secondary)', fontSize: 12 }}>💡 Try these examples:</strong><br/>
          <span style={{ color: '#4f8ef7' }}>Attendance:</span>{' '}
          "low attendance" · "attendance above 80%" · "attendance between 70 and 90" · "100% attendance"<br/>
          <span style={{ color: '#00e676' }}>Marks:</span>{' '}
          "marks above 80 in DBMS" · "scoring 92 in OS" · "students below 40 in DSA" · "top 5 students"<br/>
          <span style={{ color: '#ffab40' }}>Combined:</span>{' '}
          "80% attendance AND 85 marks in OS" · "at risk students" · "fail in DBMS"<br/>
          <span style={{ color: '#b39ddb' }}>CGPA / Exam:</span>{' '}
          "CGPA above 8" · "top students by CGPA" · "CAT1 below 10" · "FAT above 50 in OS"
        </div>
      </div>

      {/* ── Prebuilt Queries ── */}
      <div className="nl-box">
        <h3>📋 Prebuilt Query Buttons</h3>
        <p>Click a prebuilt query to preview the generated SQL, then confirm to execute.</p>
        <div className="prebuilt-grid">
          {catalogue.map(q => (
            <button
              key={q.id}
              id={`prebuilt-${q.id}`}
              className={`prebuilt-btn ${activePrebuilt === q.id ? 'active' : ''}`}
              onClick={() => handlePrebuilt(q)}
            >
              <span>
                {q.id === 'attendance_percentage' && '📊'}
                {q.id === 'low_attendance'        && '⚠️'}
                {q.id === 'top_students'          && '🏆'}
                {q.id === 'at_risk_students'      && '⛔'}
                {q.id === 'subject_avg_marks'     && '📚'}
                {q.id === 'overall_performance'   && '📈'}
                {q.id === 'grade_distribution'    && '🎓'}
                {q.id === 'cgpa_report'           && '🧮'}
              </span>
              {q.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── SQL Preview + Confirmation ── */}
      {pendingQuery && (
        <div>
          <div className="section-heading">
            <h3>📝 Generated SQL — {pendingQuery.label}</h3>
            <div className="divider" />
          </div>

          <div className="sql-preview">
            <div className="sql-preview-label">
              <span>⟨/⟩</span> SQL Query
              {pendingQuery.source === 'nl' && (
                <span style={{ marginLeft: 10, background: 'rgba(124,92,191,0.2)', color: '#b39ddb', padding: '2px 8px', borderRadius: 10, fontSize: 10 }}>
                  NL → SQL
                </span>
              )}
            </div>
            <HighlightSQL sql={pendingQuery.sql} />
          </div>

          {pendingQuery.explanation && (
            <div className="explanation-box" style={{ marginTop: 12 }}>
              <strong>📖 Explanation: </strong>{pendingQuery.explanation}
            </div>
          )}

          <div className="confirm-row">
            <p>⚡ Review the query above. Click <strong>Execute</strong> to run it against the database.</p>
            <button
              id="execute-query-btn"
              className="btn btn-success"
              onClick={handleExecute}
              disabled={execLoading}
            >
              {execLoading
                ? <><div className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} /> Running…</>
                : '▶  Execute Query'
              }
            </button>
            <button
              className="btn btn-secondary"
              onClick={() => { setPendingQuery(null); setActivePrebuilt(null) }}
            >
              ✕ Clear
            </button>
          </div>
        </div>
      )}

      {/* ── Results ── */}
      {result && (
        <div className="query-result">
          <div className="result-header">
            <h3>📊 {result.label}</h3>
            <div className="result-meta">{result.rowCount} row{result.rowCount !== 1 ? 's' : ''} returned</div>
          </div>

          <div className="explanation-box" style={{ marginBottom: 16 }}>
            <strong>📖 </strong>{result.explanation}
          </div>

          <ResultTable rows={result.rows} queryLabel={result.label} />
        </div>
      )}
    </div>
  )
}
