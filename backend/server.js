const express = require('express');
const cors    = require('cors');
const pool    = require('./db');
const { buildQuery } = require('./queryParser');
require('dotenv').config();

const app  = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// ─────────────────────────────────────────────────────────────
// SHARED SQL HELPERS (MySQL 5 – no CTEs)
// ─────────────────────────────────────────────────────────────
const GRADE_SQL = (col) =>
  `CASE WHEN ${col} >= 90 THEN 'S'
        WHEN ${col} >= 80 THEN 'A'
        WHEN ${col} >= 70 THEN 'B'
        WHEN ${col} >= 60 THEN 'C'
        WHEN ${col} >= 50 THEN 'D'
        WHEN ${col} >= 40 THEN 'E'
        ELSE 'F' END`;

const GRADE_POINTS_SQL = (col) =>
  `CASE WHEN ${col} >= 90 THEN 10
        WHEN ${col} >= 80 THEN 9
        WHEN ${col} >= 70 THEN 8
        WHEN ${col} >= 60 THEN 7
        WHEN ${col} >= 50 THEN 6
        WHEN ${col} >= 40 THEN 5
        ELSE 0 END`;

// Inline attendance % correlated subquery
const ATT_SUBQ = `(
  SELECT COALESCE(
    COUNT(CASE WHEN status = 'Present' THEN 1 END) * 100.0 / NULLIF(COUNT(*), 0),
  0)
  FROM Attendance a2
  WHERE a2.student_id = s.student_id
)`;

// Derived attendance table (for JOINs)
const ATT_DERIVED = `(
  SELECT
    student_id,
    COUNT(*)                                               AS total_classes,
    COUNT(CASE WHEN status = 'Present' THEN 1 END)         AS present_count,
    COALESCE(
      COUNT(CASE WHEN status = 'Present' THEN 1 END)
        * 100.0 / NULLIF(COUNT(*), 0), 0)                 AS attendance_pct
  FROM Attendance
  GROUP BY student_id
) AS att_d`;

// ─────────────────────────────────────────────────────────────
// PREBUILT QUERIES CATALOGUE (MySQL 5 compatible)
// ─────────────────────────────────────────────────────────────
const PREBUILT_QUERIES = {

  attendance_percentage: {
    label: 'Attendance Percentage',
    explanation:
      'Calculates attendance % per student using COUNT + CASE WHEN. '
      + 'COALESCE and NULLIF guard against division-by-zero. '
      + 'STATUS column: Regular ≥75%, Low 60–74%, Critical <60%.',
    sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  s.year,
  att_d.present_count,
  att_d.total_classes,
  ROUND(att_d.attendance_pct, 1)   AS attendance_pct,
  CASE
    WHEN att_d.attendance_pct >= 75 THEN 'Regular'
    WHEN att_d.attendance_pct >= 60 THEN 'Low'
    ELSE 'Critical'
  END                              AS attendance_status
FROM Student s
JOIN ${ATT_DERIVED} ON att_d.student_id = s.student_id
ORDER BY att_d.attendance_pct DESC`,
  },

  low_attendance: {
    label: 'Students with Low Attendance (<75%)',
    explanation:
      'Derived subquery computes attendance per student. '
      + 'WHERE att_d.attendance_pct < 75 filters the result — '
      + 'cleaner than re-computing in HAVING.',
    sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  s.year,
  att_d.present_count,
  att_d.total_classes,
  ROUND(att_d.attendance_pct, 1)   AS attendance_pct
FROM Student s
JOIN ${ATT_DERIVED} ON att_d.student_id = s.student_id
WHERE att_d.attendance_pct < 75
ORDER BY att_d.attendance_pct ASC`,
  },

  top_students: {
    label: 'Top Students by Marks',
    explanation:
      'Ranks students by AVG marks across all subjects. '
      + 'Grade via CASE WHEN (S/A/B/C/D/E/F). '
      + 'Attendance shown via correlated subquery.',
    sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  s.year,
  ROUND(AVG(m.marks), 1)           AS avg_marks,
  ${GRADE_SQL('ROUND(AVG(m.marks),1)')} AS grade,
  ROUND(${ATT_SUBQ}, 1)            AS attendance_pct
FROM Student s
JOIN Marks m ON m.student_id = s.student_id
GROUP BY s.student_id, s.name, s.department, s.year
ORDER BY avg_marks DESC`,
  },

  at_risk_students: {
    label: 'At-Risk Students (Low Attendance AND Low Marks)',
    explanation:
      'Finds students with BOTH attendance < 75% AND avg marks < 60. '
      + 'HAVING filters on two aggregates. Derived subquery replaces CTE for MySQL 5.',
    sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  s.year,
  ROUND(att_d.attendance_pct, 1)   AS attendance_pct,
  ROUND(AVG(m.marks), 1)           AS avg_marks,
  ${GRADE_SQL('ROUND(AVG(m.marks),1)')} AS grade
FROM Student s
JOIN ${ATT_DERIVED} ON att_d.student_id = s.student_id
JOIN Marks m        ON m.student_id     = s.student_id
GROUP BY s.student_id, s.name, s.department, s.year, att_d.attendance_pct
HAVING att_d.attendance_pct < 75
   AND AVG(m.marks)         < 60
ORDER BY avg_marks ASC`,
  },

  subject_avg_marks: {
    label: 'Subject-wise Average Marks',
    explanation:
      'Groups marks by subject using LEFT JOIN (subjects without marks still appear). '
      + 'Shows AVG, MIN, MAX and class grade per subject.',
    sql:
`SELECT
  sub.subject_id,
  sub.subject_name,
  f.name                           AS faculty_name,
  COUNT(DISTINCT m.student_id)     AS students_appeared,
  ROUND(AVG(m.marks), 1)           AS avg_marks,
  MIN(m.marks)                     AS min_marks,
  MAX(m.marks)                     AS max_marks,
  ${GRADE_SQL('ROUND(AVG(m.marks),1)')} AS class_grade
FROM Subject sub
LEFT JOIN Faculty f ON f.faculty_id = sub.faculty_id
LEFT JOIN Marks   m ON m.subject_id = sub.subject_id
GROUP BY sub.subject_id, sub.subject_name, f.name
ORDER BY avg_marks DESC`,
  },

  overall_performance: {
    label: 'Overall Performance Summary',
    explanation:
      'Full snapshot per student: attendance % (correlated subquery), avg marks (GROUP BY), '
      + 'and CGPA (derived subquery from ExamMarks). LEFT JOINs keep students with missing data.',
    sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  s.year,
  ROUND(${ATT_SUBQ}, 1)            AS attendance_pct,
  ROUND(AVG(m.marks), 1)           AS avg_marks,
  ${GRADE_SQL('ROUND(AVG(m.marks),1)')} AS grade,
  ROUND((
    SELECT AVG(${GRADE_POINTS_SQL('(cat1 + cat2 + fat + internal)')})
    FROM ExamMarks em2
    WHERE em2.student_id = s.student_id
  ), 2)                            AS cgpa
FROM Student s
LEFT JOIN Marks m ON m.student_id = s.student_id
GROUP BY s.student_id, s.name, s.department, s.year
ORDER BY avg_marks DESC`,
  },

  grade_distribution: {
    label: 'Grade Distribution (All Students)',
    explanation:
      'Counts how many students fall into each grade bucket (S/A/B/C/D/E/F). '
      + 'An inner subquery computes each student\'s average marks first, then the '
      + 'outer query applies the CASE expression and groups by grade. '
      + 'S≥90, A≥80, B≥70, C≥60, D≥50, E≥40, F<40.',
    sql:
`SELECT
  grade,
  COUNT(*) AS student_count
FROM (
  SELECT
    s.student_id,
    s.name,
    ROUND(AVG(m.marks), 1) AS avg_marks,
    ${GRADE_SQL('ROUND(AVG(m.marks), 1)')} AS grade
  FROM Student s
  JOIN Marks m ON m.student_id = s.student_id
  GROUP BY s.student_id, s.name
) AS student_grades
GROUP BY grade
ORDER BY
  CASE grade
    WHEN 'S' THEN 1 WHEN 'A' THEN 2 WHEN 'B' THEN 3
    WHEN 'C' THEN 4 WHEN 'D' THEN 5 WHEN 'E' THEN 6
    ELSE 7
  END`,
  },

  cgpa_report: {
    label: 'CGPA Report (All Students)',
    explanation:
      'Converts each subject\'s ExamMarks total (cat1+cat2+fat+internal) into grade points '
      + '(S=10 … F=0) then averages across subjects to get CGPA per student.',
    sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  s.year,
  ROUND(AVG(gp.grade_pts), 2)      AS cgpa
FROM Student s
JOIN (
  SELECT
    student_id,
    subject_id,
    ${GRADE_POINTS_SQL('(cat1 + cat2 + fat + internal)')} AS grade_pts
  FROM ExamMarks
) AS gp ON gp.student_id = s.student_id
GROUP BY s.student_id, s.name, s.department, s.year
ORDER BY cgpa DESC`,
  },
};

// ─────────────────────────────────────────────────────────────
// NL → SQL  (smart parser + prebuilt fallback)
// ─────────────────────────────────────────────────────────────
function nlToQuery(text) {
  const t = text.toLowerCase();

  // 1. Try smart dynamic parser
  const dynamic = buildQuery(text);
  if (dynamic) return dynamic;

  // 2. Keyword fallback to prebuilt catalogue
  const rules = [
    { keys: ['cgpa report','cgpa all'],                key: 'cgpa_report'           },
    { keys: ['grade dist'],                            key: 'grade_distribution'    },
    { keys: ['at risk','at-risk','risk'],              key: 'at_risk_students'      },
    { keys: ['low attend','absent'],                   key: 'low_attendance'        },
    { keys: ['attend'],                                key: 'attendance_percentage' },
    { keys: ['top student','topper','best student','highest','rank'], key: 'top_students' },
    { keys: ['subject','per subject','subject wise'],  key: 'subject_avg_marks'     },
    { keys: ['overall','summary','performance'],       key: 'overall_performance'   },
    { keys: ['fail','low mark','poor'],                key: 'at_risk_students'      },
    { keys: ['mark','score','grade'],                  key: 'top_students'          },
  ];

  for (const rule of rules) {
    if (rule.keys.some(k => t.includes(k))) return PREBUILT_QUERIES[rule.key];
  }
  return null;
}

// ─────────────────────────────────────────────────────────────
// HELPER: safe DB error response
// ─────────────────────────────────────────────────────────────
function dbErr(res, err) {
  console.error('DB Error:', err.message);
  res.status(500).json({ success: false, error: err.message });
}

// ─────────────────────────────────────────────────────────────
// ROUTES – Data viewers
// ─────────────────────────────────────────────────────────────

app.get('/api/students', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM Student ORDER BY student_id');
    res.json({ success: true, data: rows });
  } catch (err) { dbErr(res, err); }
});

app.get('/api/faculty', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM Faculty ORDER BY faculty_id');
    res.json({ success: true, data: rows });
  } catch (err) { dbErr(res, err); }
});

app.get('/api/subjects', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT sub.*, f.name AS faculty_name
      FROM Subject sub
      LEFT JOIN Faculty f ON f.faculty_id = sub.faculty_id
      ORDER BY sub.subject_id`);
    res.json({ success: true, data: rows });
  } catch (err) { dbErr(res, err); }
});

app.get('/api/attendance', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT a.attendance_id, s.name AS student_name, s.student_id,
             sub.subject_name, a.date, a.status
      FROM Attendance a
      JOIN Student s   ON a.student_id  = s.student_id
      JOIN Subject sub ON a.subject_id  = sub.subject_id
      ORDER BY a.date DESC, s.name
      LIMIT 300`);
    res.json({ success: true, data: rows });
  } catch (err) { dbErr(res, err); }
});

app.get('/api/marks', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT m.marks_id, s.name AS student_name, s.student_id,
             sub.subject_name, m.marks,
             ${GRADE_SQL('m.marks')} AS grade
      FROM Marks m
      JOIN Student s   ON m.student_id = s.student_id
      JOIN Subject sub ON m.subject_id = sub.subject_id
      ORDER BY s.name, sub.subject_name`);
    res.json({ success: true, data: rows });
  } catch (err) { dbErr(res, err); }
});

// ─────────────────────────────────────────────────────────────
// ROUTE – ExamMarks (CGPA)
// ─────────────────────────────────────────────────────────────
app.get('/api/exammarks', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        s.student_id,
        s.name                                AS student_name,
        s.department,
        sub.subject_name,
        em.cat1,
        em.cat2,
        em.fat,
        em.internal,
        (em.cat1 + em.cat2 + em.fat + em.internal)              AS total_marks,
        ${GRADE_SQL('(em.cat1 + em.cat2 + em.fat + em.internal)')} AS grade,
        ${GRADE_POINTS_SQL('(em.cat1 + em.cat2 + em.fat + em.internal)')} AS grade_pts
      FROM ExamMarks em
      JOIN Student s   ON s.student_id   = em.student_id
      JOIN Subject sub ON sub.subject_id = em.subject_id
      ORDER BY s.name, sub.subject_name`);
    res.json({ success: true, data: rows });
  } catch (err) { dbErr(res, err); }
});

// CGPA per student
app.get('/api/cgpa', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        s.student_id,
        s.name,
        s.department,
        s.year,
        ROUND(AVG(${GRADE_POINTS_SQL('(em.cat1 + em.cat2 + em.fat + em.internal)')}), 2) AS cgpa
      FROM Student s
      JOIN ExamMarks em ON em.student_id = s.student_id
      GROUP BY s.student_id, s.name, s.department, s.year
      ORDER BY cgpa DESC`);
    res.json({ success: true, data: rows });
  } catch (err) { dbErr(res, err); }
});

// ─────────────────────────────────────────────────────────────
// ROUTE – Dashboard summary
// ─────────────────────────────────────────────────────────────
app.get('/api/dashboard', async (req, res) => {
  try {
    const [[{ total_students }]] = await pool.query(
      'SELECT COUNT(*) AS total_students FROM Student');

    const [[{ avg_attendance }]] = await pool.query(`
      SELECT ROUND(AVG(pct), 2) AS avg_attendance
      FROM (
        SELECT student_id,
               COALESCE(
                 COUNT(CASE WHEN status='Present' THEN 1 END)*100.0/NULLIF(COUNT(*),0),
               0) AS pct
        FROM Attendance GROUP BY student_id
      ) AS t`);

    const [[{ avg_marks }]] = await pool.query(
      'SELECT ROUND(AVG(marks), 2) AS avg_marks FROM Marks');

    const [[top]] = await pool.query(`
      SELECT s.student_id, s.name, ROUND(AVG(m.marks),1) AS avg_marks
      FROM Student s
      JOIN Marks m ON s.student_id = m.student_id
      GROUP BY s.student_id, s.name
      ORDER BY avg_marks DESC
      LIMIT 1`);

    const [low_attendance] = await pool.query(`
      SELECT s.student_id, s.name,
             ROUND(att_d.attendance_pct, 1) AS attendance_pct
      FROM Student s
      JOIN (
        SELECT student_id,
               COALESCE(
                 COUNT(CASE WHEN status='Present' THEN 1 END)*100.0/NULLIF(COUNT(*),0),
               0) AS attendance_pct
        FROM Attendance GROUP BY student_id
      ) AS att_d ON att_d.student_id = s.student_id
      WHERE att_d.attendance_pct < 75
      ORDER BY att_d.attendance_pct ASC`);

    const [low_marks] = await pool.query(`
      SELECT s.student_id, s.name, ROUND(AVG(m.marks),1) AS avg_marks
      FROM Student s
      JOIN Marks m ON s.student_id = m.student_id
      GROUP BY s.student_id, s.name
      HAVING AVG(m.marks) < 60
      ORDER BY avg_marks ASC`);

    const [chart_data] = await pool.query(`
      SELECT s.student_id, s.name,
             ROUND(att_d.attendance_pct, 1) AS attendance_pct,
             ROUND(AVG(m.marks), 1)         AS avg_marks
      FROM Student s
      JOIN (
        SELECT student_id,
               COALESCE(
                 COUNT(CASE WHEN status='Present' THEN 1 END)*100.0/NULLIF(COUNT(*),0),
               0) AS attendance_pct
        FROM Attendance GROUP BY student_id
      ) AS att_d ON att_d.student_id = s.student_id
      JOIN Marks m ON m.student_id = s.student_id
      GROUP BY s.student_id, s.name, att_d.attendance_pct
      ORDER BY s.student_id`);

    res.json({
      success: true,
      data: { total_students, avg_attendance, avg_marks,
              top_performer: top || null, low_attendance, low_marks, chart_data },
    });
  } catch (err) { dbErr(res, err); }
});

// ─────────────────────────────────────────────────────────────
// ROUTE – Prebuilt catalogue
// ─────────────────────────────────────────────────────────────
app.get('/api/queries/prebuilt', (req, res) => {
  const data = Object.entries(PREBUILT_QUERIES).map(([id, q]) => ({
    id, label: q.label, sql: q.sql, explanation: q.explanation,
  }));
  res.json({ success: true, data });
});

// ─────────────────────────────────────────────────────────────
// ROUTE – NL → SQL
// ─────────────────────────────────────────────────────────────
app.post('/api/queries/nl', (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ success: false, error: 'text is required' });

  const q = nlToQuery(text);
  if (!q) {
    return res.json({
      success: false,
      error:
        'Could not understand. Try: "attendance percentage", "low attendance", '
        + '"marks above 80 in DBMS", "students below 40 in OS", "top 5 students", '
        + '"at risk students", "CGPA above 8", "students with CGPA above 7", '
        + '"students with CAT1 below 10", "top students by CGPA".',
    });
  }
  res.json({ success: true, data: { sql: q.sql, explanation: q.explanation, label: q.label } });
});

// ─────────────────────────────────────────────────────────────
// ROUTE – Execute query (SELECT only)
// ─────────────────────────────────────────────────────────────
app.post('/api/queries/execute', async (req, res) => {
  const { queryId, customSql } = req.body;

  let sql, explanation, label;

  if (queryId && PREBUILT_QUERIES[queryId]) {
    ({ sql, explanation, label } = PREBUILT_QUERIES[queryId]);
  } else if (customSql) {
    if (!customSql.trim().toUpperCase().startsWith('SELECT')) {
      return res.status(400).json({ success: false, error: 'Only SELECT statements are allowed.' });
    }
    sql         = customSql.trim();
    explanation = 'Custom query executed.';
    label       = 'Custom Query';
  } else {
    return res.status(400).json({ success: false, error: 'queryId or customSql is required.' });
  }

  try {
    const [rows] = await pool.query(sql);
    res.json({ success: true, data: { rows, sql, explanation, label, rowCount: rows.length } });
  } catch (err) {
    // Return EXACT MySQL error – critical for debugging
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// ROUTE – Health check
// ─────────────────────────────────────────────────────────────
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ success: true, message: 'Database connected ✓' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`\n🚀  Server → http://localhost:${PORT}`);
  console.log(`📊  DB: ${process.env.DB_NAME || 'student_dashboard'}\n`);
});
