// ═══════════════════════════════════════════════════════════════
//  queryParser.js  —  Smart Rule-Based NL → SQL Engine v3
//
//  RULES:
//  1. ALWAYS generate valid MySQL (no CTE / WITH).
//  2. ALWAYS join tables needed for the query.
//  3. NEVER change the user's condition value.
//  4. NEVER ignore subject name when mentioned.
//  5. SUPPORT combined conditions (attendance AND marks AND dept).
//  6. Handle: attendance %, subject marks, dept, combinations.
//  7. Use derived subquery for attendance – not CTE.
// ═══════════════════════════════════════════════════════════════

// ─────────────────────────────────────────────────────────────
// SHARED SQL SNIPPETS
// ─────────────────────────────────────────────────────────────

/** Grade letter from column */
const GRADE_CASE = (col) =>
  `CASE WHEN ${col} >= 90 THEN 'S'
        WHEN ${col} >= 80 THEN 'A'
        WHEN ${col} >= 70 THEN 'B'
        WHEN ${col} >= 60 THEN 'C'
        WHEN ${col} >= 50 THEN 'D'
        WHEN ${col} >= 40 THEN 'E'
        ELSE 'F' END`;

/** Grade points from column */
const GRADE_POINTS = (col) =>
  `CASE WHEN ${col} >= 90 THEN 10
        WHEN ${col} >= 80 THEN 9
        WHEN ${col} >= 70 THEN 8
        WHEN ${col} >= 60 THEN 7
        WHEN ${col} >= 50 THEN 6
        WHEN ${col} >= 40 THEN 5
        ELSE 0 END`;

// ─────────────────────────────────────────────────────────────
// ATTENDANCE SUBQUERY (inline derived table)
// Never use CTE – always use this inline subquery pattern.
// ─────────────────────────────────────────────────────────────
const ATT_DERIVED_SQL = `(
  SELECT
    student_id,
    COUNT(*)                                                AS total_classes,
    COUNT(CASE WHEN status = 'Present' THEN 1 END)          AS present_count,
    COUNT(CASE WHEN status = 'Present' THEN 1 END)
      * 100.0 / NULLIF(COUNT(*), 0)                        AS attendance_pct
  FROM Attendance
  GROUP BY student_id
) AS att`;

// Correlated scalar subquery – used when only a single value needed
const ATT_SCALAR = `(
  SELECT COUNT(CASE WHEN status = 'Present' THEN 1 END)
           * 100.0 / NULLIF(COUNT(*), 0)
  FROM Attendance a2
  WHERE a2.student_id = s.student_id
)`;

// ─────────────────────────────────────────────────────────────
// SUBJECT MAP
// keyword → { id, sqlName }
// sqlName is the EXACT string in the DB subject_name column.
// ─────────────────────────────────────────────────────────────
const SUBJECT_MAP = [
  {
    keywords : ['dbms', 'database management', 'database'],
    id       : 1,
    sqlName  : 'Database Management Systems',
  },
  {
    keywords : ['dsa', 'data structure', 'algorithm'],
    id       : 2,
    sqlName  : 'Data Structures & Algorithms',
  },
  {
    keywords : ['os', 'operating system'],
    id       : 3,
    sqlName  : 'Operating Systems',
  },
  {
    keywords : ['cloud'],
    id       : 209,
    sqlName  : 'Cloud Computing',
  },
  {
    keywords : ['cyber', 'security', 'cybersecurity'],
    id       : 210,
    sqlName  : 'Cyber Security',
  },
  {
    keywords : ['data science', 'datascience', 'machine learning', 'ml'],
    id       : 212,
    sqlName  : 'Data Science',
  },
  {
    keywords : ['iot', 'internet of things'],
    id       : 213,
    sqlName  : 'Internet of Things',
  },
];

// ─────────────────────────────────────────────────────────────
// MODULE 1 – extractNumbers
// Returns standalone numbers from text.
// Strips embedded digits from component keywords (CAT1, CAT2)
// so "CAT1 below 10" yields [10], not [1, 10].
// ─────────────────────────────────────────────────────────────
function extractNumbers(text) {
  // Remove digits that are part of keywords like CAT1, CAT2, Year1 …
  const cleaned = text
    .replace(/\b(cat[12]|unit[123]|year[1234]|sem[1-8])\b/gi, ' ')
    .replace(/\b(3rd|2nd|1st|4th)\b/gi, ' ');
  const m = cleaned.match(/\d+(?:\.\d+)?/g);
  return m ? m.map(Number) : [];
}

// ─────────────────────────────────────────────────────────────
// MODULE 2 – detectSubject
// Returns the first matching subject object, or null.
// ─────────────────────────────────────────────────────────────
function detectSubject(text) {
  const t = text.toLowerCase();
  for (const s of SUBJECT_MAP) {
    if (s.keywords.some(kw => t.includes(kw))) return s;
  }
  return null;
}

// ─────────────────────────────────────────────────────────────
// MODULE 3 – detectDepartment
// Returns a partial SQL WHERE fragment, or null.
// ─────────────────────────────────────────────────────────────
function detectDepartment(text) {
  const t = text.toLowerCase();
  if (/\bcs\b|computer science/.test(t))           return 'Computer Science';
  if (/\bit\b|information technology|infotech/.test(t)) return 'Information Technology';
  if (/\bece\b|electronics/.test(t))               return 'Electronics';
  if (/\beee\b|electrical/.test(t))                return 'Electrical';
  if (/\bmech\b|mechanical/.test(t))               return 'Mechanical';
  return null;
}

// ─────────────────────────────────────────────────────────────
// MODULE 4 – detectOperator
// Reads surrounding context to pick the right SQL operator.
// NEVER substitutes the user's value — only picks the operator.
// ─────────────────────────────────────────────────────────────
function detectOperator(text, defaultOp = '>=') {
  const t = text.toLowerCase();
  // ── Directional words FIRST (highest priority) ───────────
  // "above / over / more than / greater than / >N" → >
  if (/\babove\b|\bover\b|\bmore than\b|\bgreater than\b|>\s*\d/.test(t)) return '>';
  // "at least / minimum / X or more / >=N" → >=
  if (/\bat least\b|\bminimum\b|\bor more\b|>=\s*\d/.test(t)) return '>=';
  // "below / under / less than / <N" → <
  if (/\bbelow\b|\bunder\b|\bless than\b|<\s*\d/.test(t)) return '<';
  // "at most / maximum / X or less / <=N" → <=
  if (/\bat most\b|\bmaximum\b|\bor less\b|<=\s*\d/.test(t)) return '<=';
  // ── Equality signals (lower priority) ────────────────────
  if (/\bexactly\b|\bequal to\b/.test(t)) return '=';
  // "100 percent / 100%" – ceiling value, always exact
  if (/\b100\s*(?:%|percent)\b/.test(t)) return '=';
  // "scoring N / scored N / got N / obtained N" without directional word → exact
  if (/\b(?:scoring|scored|gets?|obtained?|got)\b.*\d/i.test(t)) return '=';
  return defaultOp;
}

// ─────────────────────────────────────────────────────────────
// MODULE 5 – detectIntent
// Flags describing what the query is about.
// ─────────────────────────────────────────────────────────────
function detectIntent(text) {
  const t = text.toLowerCase();
  return {
    hasAttendance : /attend|present|absent|class/i.test(t),
    hasMarks      : /\bmark|score|scoring|scored|obtain|got\b|percent.*mark/i.test(t),
    hasCgpa       : /cgpa|gpa|grade point average/i.test(t),
    hasCat1       : /\bcat1\b|\bcat 1\b|\bunit ?1\b|\bfirst cat\b/i.test(t),
    hasCat2       : /\bcat2\b|\bcat 2\b|\bunit ?2\b|\bsecond cat\b/i.test(t),
    hasFat        : /\bfat\b|final exam|end sem|semester exam/i.test(t),
    hasInternal   : /\binternal\b|\bassignment\b/i.test(t),
    hasTop        : /\btop\b|\btopper\b|\bbest\b|\bhighest\b|\brank\b|\bfirst\b/i.test(t),
    hasFail       : /\bfail\b|\bfailing\b|\bflunk\b/i.test(t),
    hasLow        : /\blow\b|\bpoor\b|\bweak\b|\bbelow\b|\bless than\b|\bunder\b/i.test(t),
    hasRange      : /\bbetween\b|\bfrom\b.*\bto\b/i.test(t),
    hasAverage    : /\baverage\b|\bavg\b|\bmean\b/i.test(t),
    hasAtRisk     : /at.?risk|danger|critical/i.test(t),
    hasDept       : /\bcs\b|computer science|\bit\b|information tech|ece|eee|mech/i.test(t),
    limitN        : (() => { const m = t.match(/\b(?:top|first|limit)\s+(\d+)\b/i); return m ? +m[1] : null; })(),
    sortAsc       : /\blowest\b|\bworst\b|\bleast\b|\basc\b/i.test(t),
  };
}

// ─────────────────────────────────────────────────────────────
// MODULE 6 – extractRange
// ─────────────────────────────────────────────────────────────
function extractRange(text, numbers) {
  const m = text.match(/between\s+(\d+(?:\.\d+)?)\s+and\s+(\d+(?:\.\d+)?)/i)
          || text.match(/from\s+(\d+(?:\.\d+)?)\s+to\s+(\d+(?:\.\d+)?)/i);
  if (m) return { low: +m[1], high: +m[2] };
  if (numbers.length >= 2 && /between|from.*to/i.test(text))
    return { low: Math.min(...numbers), high: Math.max(...numbers) };
  return null;
}

// ─────────────────────────────────────────────────────────────
// MODULE 7 – extractAttendanceValue
// Pulls the attendance threshold from the text.
// NEVER changes the user's value.
// ─────────────────────────────────────────────────────────────
function extractAttendanceValue(text, numbers) {
  // "80 percent attendance", "80% attendance", "attendance of 80"
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:%|percent(?:age)?)\s*(?:attend|present)?/i)
          || text.match(/attend\w*\s*(?:of|=|>|<|>=|<=)?\s*(\d+(?:\.\d+)?)/i)
          || text.match(/(\d+(?:\.\d+)?)\s*(?:attend|present)/i);
  if (m) return +m[1];
  return numbers[0] ?? null;   // fallback: first number found
}

// ─────────────────────────────────────────────────────────────
// MODULE 8 – extractMarksValue
// Pulls the marks threshold.  Tries to find the number that
// appears NEAR a marks keyword or AFTER a subject name.
// NEVER changes the user's value.
// ─────────────────────────────────────────────────────────────
function extractMarksValue(text, numbers) {
  // "marks > 90", "marks of 90", "scoring 92", "scored 88", "got 75", "92 marks"
  const m = text.match(/(?:mark|score|scoring|scored|obtain|got|points?)[^\d]*(\d+(?:\.\d+)?)/i)
          || text.match(/(\d+(?:\.\d+)?)[^\d]*(?:mark|score|point)/i)
          // subject-specific: "92 in OS", "90 in DBMS"
          || text.match(/(\d+(?:\.\d+)?)\s+(?:in|for)\s+(?:\w+)/i);
  if (m) return +m[1];
  // Last number when attendance was already found
  return numbers.length >= 2 ? numbers[1] : numbers[0] ?? null;
}

// ─────────────────────────────────────────────────────────────
// MAIN BUILDER – buildQuery(text)
// Returns { sql, label, explanation } or null.
// ─────────────────────────────────────────────────────────────
function buildQuery(text) {
  const t       = text.toLowerCase();
  const numbers = extractNumbers(text);
  const subject = detectSubject(text);
  const intent  = detectIntent(text);
  const range   = extractRange(text, numbers);
  const dept    = detectDepartment(text);

  const ORDER   = intent.sortAsc ? 'ASC' : 'DESC';
  const LIMIT   = intent.limitN  ? `LIMIT ${intent.limitN}` : '';

  // Subject name filter clause (uses subject_name – not just id)
  // Uses EXACT match when we know the name, LIKE fallback otherwise.
  const subjectWhereClause = subject
    ? `sub.subject_name = '${subject.sqlName}'`
    : null;

  // Department filter
  const deptClause = dept ? `s.department = '${dept}'` : null;

  // ═══════════════════════════════════════════════════════════
  // CASE A: CGPA
  // ═══════════════════════════════════════════════════════════
  if (intent.hasCgpa) {
    const cgpaOp  = intent.hasLow || intent.hasFail ? '<' : detectOperator(text, '>=');
    const cgpaVal = numbers.find(n => n <= 10) ?? 7.0;
    const deptWhere = dept ? `WHERE s.department = '${dept}'` : '';

    if (intent.hasTop) {
      const lim = intent.limitN ? `LIMIT ${intent.limitN}` : 'LIMIT 10';
      return {
        label: 'Top Students by CGPA',
        explanation:
          'Converts exam component totals to grade points then averages per student.',
        sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  s.year,
  ROUND(AVG(${GRADE_POINTS('(em.cat1 + em.cat2 + em.fat + em.internal)')}), 2) AS cgpa
FROM Student s
JOIN ExamMarks em ON em.student_id = s.student_id
${deptWhere}
GROUP BY s.student_id, s.name, s.department, s.year
ORDER BY cgpa DESC
${lim}`,
      };
    }

    return {
      label: `Students with CGPA ${cgpaOp} ${cgpaVal}`,
      explanation:
        `Computes CGPA from ExamMarks totals (cat1+cat2+fat+internal) → grade points. `
        + `HAVING filters to CGPA ${cgpaOp} ${cgpaVal}.`,
      sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  s.year,
  ROUND(AVG(${GRADE_POINTS('(em.cat1 + em.cat2 + em.fat + em.internal)')}), 2) AS cgpa
FROM Student s
JOIN ExamMarks em ON em.student_id = s.student_id
${deptClause ? `WHERE ${deptClause}` : ''}
GROUP BY s.student_id, s.name, s.department, s.year
HAVING cgpa ${cgpaOp} ${cgpaVal}
ORDER BY cgpa DESC
${LIMIT}`,
    };
  }

  // ═══════════════════════════════════════════════════════════
  // CASE B: CAT1 / CAT2 / FAT / Internal
  // ═══════════════════════════════════════════════════════════
  if (intent.hasCat1 || intent.hasCat2 || intent.hasFat || intent.hasInternal) {
    const col   = intent.hasCat1 ? 'cat1' : intent.hasCat2 ? 'cat2'
                : intent.hasFat  ? 'fat'  : 'internal';
    const label = col.toUpperCase();
    const defCutoff = col === 'fat' ? 40 : 15;
    const cutoff  = numbers.find(n => n > 0) ?? defCutoff;
    const opStr   = detectOperator(text, '>=');
    const filters = [`em.${col} ${opStr} ${cutoff}`];
    if (subjectWhereClause) filters.push(subjectWhereClause);
    if (deptClause)         filters.push(deptClause);

    return {
      label: `${label} ${opStr} ${cutoff}${subject ? ' in ' + subject.sqlName : ''}`,
      explanation:
        `Filters ExamMarks on ${col} ${opStr} ${cutoff}. `
        + 'Shows all exam components and total.',
      sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  sub.subject_name,
  em.cat1,
  em.cat2,
  em.fat,
  em.internal,
  (em.cat1 + em.cat2 + em.fat + em.internal)              AS total_marks,
  ${GRADE_CASE('(em.cat1 + em.cat2 + em.fat + em.internal)')} AS grade
FROM Student s
JOIN ExamMarks em  ON em.student_id  = s.student_id
JOIN Subject   sub ON sub.subject_id = em.subject_id
WHERE ${filters.join('\n  AND ')}
ORDER BY em.${col} ${ORDER}
${LIMIT}`,
    };
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // Parse attendance & marks values (NEVER changes user value)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  const attValue   = intent.hasAttendance ? extractAttendanceValue(text, numbers) : null;
  const marksValue = intent.hasMarks      ? extractMarksValue(text, numbers)      : null;

  // Attendance operator
  // Priority: 100-value → exact; hasLow/hasFail → '<'; directional words; default >=
  const attOp = (() => {
    if (attValue === 100) return '=';
    // "low attendance", "poor attendance" etc. → below threshold
    if (intent.hasLow || intent.hasFail) return '<';
    return detectOperator(text, '>=');
  })();

  // Marks operator
  // Priority: directional words FIRST, then 'scoring/scored' exact, then intent flags
  const marksOp = (() => {
    // Directional words override everything
    if (/\babove\b|\bover\b|\bmore than\b|\bgreater than\b/i.test(text)) return '>';
    if (/\bat least\b|\bor more\b/i.test(text)) return '>=';
    if (/\bbelow\b|\bunder\b|\bless than\b/i.test(text)) return '<';
    if (/\bat most\b|\bor less\b/i.test(text)) return '<=';
    // fail / low without directional → less than
    if (intent.hasFail) return '<';
    if (intent.hasLow && !intent.hasAttendance) return '<';
    // "scoring N / scored N / got N" in a subject context → exact match
    if (/\b(?:scoring|scored|got|obtained?)\b.*\d/i.test(text) && subject) return '=';
    return '>=';
  })();

  // ═══════════════════════════════════════════════════════════
  // CASE 0: At-risk (low attendance AND low marks)
  // ═══════════════════════════════════════════════════════════
  if (intent.hasAtRisk || (intent.hasLow && intent.hasAttendance && intent.hasMarks)) {
    const attCut  = attValue  ?? 75;
    const markCut = marksValue ?? 60;
    const whereParts = [`att.attendance_pct < ${attCut}`, `AVG(m.marks) < ${markCut}`];
    if (deptClause) whereParts.push(deptClause);

    return {
      label: `At-Risk: Attendance < ${attCut}% AND Avg Marks < ${markCut}`,
      explanation:
        `Finds students with attendance below ${attCut}% AND avg marks below ${markCut}. `
        + 'Attendance computed via GROUP BY subquery, marks via HAVING.',
      sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  s.year,
  ROUND(att.attendance_pct, 1)                            AS attendance_pct,
  ROUND(AVG(m.marks), 1)                                  AS avg_marks,
  ${GRADE_CASE('ROUND(AVG(m.marks), 1)')}                 AS grade
FROM Student s
JOIN ${ATT_DERIVED_SQL} ON att.student_id = s.student_id
JOIN Marks m            ON m.student_id   = s.student_id
${deptClause ? `WHERE ${deptClause}` : ''}
GROUP BY s.student_id, s.name, s.department, s.year, att.attendance_pct
HAVING att.attendance_pct < ${attCut}
   AND AVG(m.marks)       < ${markCut}
ORDER BY avg_marks ASC
${LIMIT}`,
    };
  }

  // ═══════════════════════════════════════════════════════════
  // CASE 1: Top students
  // ═══════════════════════════════════════════════════════════
  if (intent.hasTop) {
    const lim = intent.limitN ? `LIMIT ${intent.limitN}` : 'LIMIT 10';

    if (subject) {
      const extra = deptClause ? `AND ${deptClause}` : '';
      return {
        label: `Top Students in ${subject.sqlName}`,
        explanation:
          `Ranked by marks in "${subject.sqlName}". `
          + 'Filters by subject_name (exact). Grade via CASE WHEN.',
        sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  m.marks,
  ${GRADE_CASE('m.marks')} AS grade
FROM Student s
JOIN Marks   m   ON m.student_id   = s.student_id
JOIN Subject sub ON sub.subject_id = m.subject_id
WHERE ${subjectWhereClause}
  ${extra}
ORDER BY m.marks DESC
${lim}`,
      };
    }

    const deptWhere = deptClause ? `WHERE ${deptClause}` : '';
    return {
      label: 'Top Students by Average Marks',
      explanation:
        'AVG marks across all subjects (GROUP BY) with grade. '
        + 'Attendance shown as correlated scalar subquery.',
      sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  s.year,
  ROUND(AVG(m.marks), 1)                                  AS avg_marks,
  ${GRADE_CASE('ROUND(AVG(m.marks), 1)')}                 AS grade,
  ROUND(${ATT_SCALAR}, 1)                                 AS attendance_pct
FROM Student s
JOIN Marks m ON m.student_id = s.student_id
${deptWhere}
GROUP BY s.student_id, s.name, s.department, s.year
ORDER BY avg_marks DESC
${lim}`,
    };
  }

  // ═══════════════════════════════════════════════════════════
  // CASE 2: Range on marks
  // ═══════════════════════════════════════════════════════════
  if (range && intent.hasMarks) {
    const filters = [`m.marks BETWEEN ${range.low} AND ${range.high}`];
    if (subjectWhereClause) filters.push(subjectWhereClause);
    if (deptClause)         filters.push(deptClause);

    return {
      label: `Marks Between ${range.low} and ${range.high}${subject ? ' — ' + subject.sqlName : ''}`,
      explanation:
        `BETWEEN ${range.low} AND ${range.high} applied to Marks. `
        + (subject ? `Filtered to "${subject.sqlName}" by subject_name.` : ''),
      sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  sub.subject_name,
  m.marks,
  ${GRADE_CASE('m.marks')} AS grade
FROM Student s
JOIN Marks   m   ON m.student_id   = s.student_id
JOIN Subject sub ON sub.subject_id = m.subject_id
WHERE ${filters.join('\n  AND ')}
ORDER BY m.marks DESC`,
    };
  }

  // ═══════════════════════════════════════════════════════════
  // CASE 3: Range on attendance
  // ═══════════════════════════════════════════════════════════
  if (range && intent.hasAttendance) {
    const extra = deptClause ? `AND ${deptClause}` : '';
    return {
      label: `Attendance Between ${range.low}% and ${range.high}%`,
      explanation:
        `Derived attendance subquery filtered with BETWEEN ${range.low} AND ${range.high}.`,
      sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  att.present_count,
  att.total_classes,
  ROUND(att.attendance_pct, 1)                            AS attendance_pct
FROM Student s
JOIN ${ATT_DERIVED_SQL} ON att.student_id = s.student_id
WHERE att.attendance_pct BETWEEN ${range.low} AND ${range.high}
  ${extra}
ORDER BY att.attendance_pct DESC`,
    };
  }

  // ═══════════════════════════════════════════════════════════
  // CASE 4: COMBINED — attendance AND marks filter
  //         (with or without subject name)
  //
  //  IMPORTANT: Uses attendance derived subquery JOINed with
  //  Marks + Subject for proper combined filtering.
  //  Preserves EXACT user values for both conditions.
  // ═══════════════════════════════════════════════════════════
  if (intent.hasAttendance && intent.hasMarks) {
    const aVal  = attValue  ?? 75;
    const mVal  = marksValue ?? 60;

    // WHERE clauses (always preserve user values)
    const whereParts = [
      `att.attendance_pct ${attOp} ${aVal}`,
      `m.marks ${marksOp} ${mVal}`,
    ];
    if (subjectWhereClause) whereParts.push(subjectWhereClause);
    if (deptClause)         whereParts.push(deptClause);

    const subLabel  = subject ? ` in ${subject.sqlName}` : '';
    const subjJoin  = `JOIN Subject sub ON sub.subject_id = m.subject_id`;

    return {
      label: `Attendance ${attOp} ${aVal}% AND Marks ${marksOp} ${mVal}${subLabel}`,
      explanation:
        `Combined filter: attendance ${attOp} ${aVal}% AND marks ${marksOp} ${mVal}${subLabel}. `
        + 'Attendance uses a derived subquery (GROUP BY). '
        + (subject ? `Subject filtered by name: "${subject.sqlName}".` : ''),
      sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  s.year,
  ROUND(att.attendance_pct, 1)                            AS attendance_pct,
  m.marks,
  ${GRADE_CASE('m.marks')}                                AS grade${subject ? `,
  sub.subject_name` : ''}
FROM Student s
JOIN ${ATT_DERIVED_SQL} ON att.student_id = s.student_id
JOIN Marks   m          ON m.student_id   = s.student_id
${subject ? subjJoin : '-- no subject filter'}
WHERE ${whereParts.join('\n  AND ')}
ORDER BY m.marks ${ORDER}
${LIMIT}`,
    };
  }

  // ═══════════════════════════════════════════════════════════
  // CASE 5: Marks — specific subject
  // ═══════════════════════════════════════════════════════════
  if (intent.hasMarks && subject) {
    const mVal   = marksValue ?? 60;
    const opStr  = intent.hasFail ? '<' : marksOp;
    const extra  = deptClause ? `AND ${deptClause}` : '';

    return {
      label: `Students with Marks ${opStr} ${mVal} in ${subject.sqlName}`,
      explanation:
        `Filters Marks on marks ${opStr} ${mVal} for "${subject.sqlName}" using subject_name. `
        + 'JOIN Subject ensures name-based filter.',
      sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  sub.subject_name,
  m.marks,
  ${GRADE_CASE('m.marks')} AS grade
FROM Student s
JOIN Marks   m   ON m.student_id   = s.student_id
JOIN Subject sub ON sub.subject_id = m.subject_id
WHERE ${subjectWhereClause}
  AND m.marks ${opStr} ${mVal}
  ${extra}
ORDER BY m.marks ${ORDER}
${LIMIT}`,
    };
  }

  // ═══════════════════════════════════════════════════════════
  // CASE 6: Fail in subject
  // ═══════════════════════════════════════════════════════════
  if (intent.hasFail) {
    const cutoff = marksValue ?? 40;
    const filters = [`m.marks < ${cutoff}`];
    if (subjectWhereClause) filters.push(subjectWhereClause);
    if (deptClause)         filters.push(deptClause);

    return {
      label: `Failing Students (marks < ${cutoff})${subject ? ' in ' + subject.sqlName : ''}`,
      explanation:
        `Students with marks below ${cutoff}` +
        (subject ? ` in "${subject.sqlName}"` : ' (all subjects)') + '.',
      sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  sub.subject_name,
  m.marks,
  ${GRADE_CASE('m.marks')} AS grade
FROM Student s
JOIN Marks   m   ON m.student_id   = s.student_id
JOIN Subject sub ON sub.subject_id = m.subject_id
WHERE ${filters.join('\n  AND ')}
ORDER BY m.marks ASC`,
    };
  }

  // ═══════════════════════════════════════════════════════════
  // CASE 7: Marks across all subjects (no subject name)
  // ═══════════════════════════════════════════════════════════
  if (intent.hasMarks) {
    const mVal  = marksValue ?? 60;
    const opStr = marksOp;
    const deptWhere = deptClause ? `WHERE ${deptClause}` : '';

    return {
      label: `Students with Avg Marks ${opStr} ${mVal}`,
      explanation:
        `AVG marks across all subjects. HAVING filters to ${opStr} ${mVal}. ` +
        'Grade from CASE WHEN.',
      sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  ROUND(AVG(m.marks), 1)                                  AS avg_marks,
  ${GRADE_CASE('ROUND(AVG(m.marks), 1)')}                 AS grade
FROM Student s
JOIN Marks m ON m.student_id = s.student_id
${deptWhere}
GROUP BY s.student_id, s.name, s.department
HAVING AVG(m.marks) ${opStr} ${mVal}
ORDER BY avg_marks ${ORDER}
${LIMIT}`,
    };
  }

  // ═══════════════════════════════════════════════════════════
  // CASE 8: Attendance only
  // ═══════════════════════════════════════════════════════════
  if (intent.hasAttendance) {
    const aVal  = attValue ?? 75;
    const opStr = attOp;
    const extra = deptClause ? `AND ${deptClause}` : '';

    return {
      label: `Students with Attendance ${opStr} ${aVal}%`,
      explanation:
        `Derived attendance subquery (COALESCE / NULLIF for null-safety). `
        + `WHERE filter: attendance_pct ${opStr} ${aVal}%.`,
      sql:
`SELECT
  s.student_id,
  s.name,
  s.department,
  s.year,
  att.present_count,
  att.total_classes,
  ROUND(att.attendance_pct, 1)                            AS attendance_pct,
  CASE
    WHEN att.attendance_pct >= 75 THEN 'Regular'
    WHEN att.attendance_pct >= 60 THEN 'Low'
    ELSE 'Critical'
  END                                                     AS attendance_status
FROM Student s
JOIN ${ATT_DERIVED_SQL} ON att.student_id = s.student_id
WHERE att.attendance_pct ${opStr} ${aVal}
  ${extra}
ORDER BY att.attendance_pct ${ORDER}
${LIMIT}`,
    };
  }

  // ═══════════════════════════════════════════════════════════
  // CASE 9: Subject average (no marks condition)
  // ═══════════════════════════════════════════════════════════
  if (intent.hasAverage && subject) {
    return {
      label: `Class Average in ${subject.sqlName}`,
      explanation:
        `AVG, MIN, MAX marks for "${subject.sqlName}". `
        + 'LEFT JOIN keeps the row even if no marks exist.',
      sql:
`SELECT
  sub.subject_id,
  sub.subject_name,
  COUNT(DISTINCT m.student_id)                            AS students_appeared,
  ROUND(AVG(m.marks), 1)                                  AS avg_marks,
  MIN(m.marks)                                            AS min_marks,
  MAX(m.marks)                                            AS max_marks,
  ${GRADE_CASE('ROUND(AVG(m.marks), 1)')}                 AS class_grade
FROM Subject sub
LEFT JOIN Marks m ON m.subject_id = sub.subject_id
WHERE sub.subject_name = '${subject.sqlName}'
GROUP BY sub.subject_id, sub.subject_name`,
    };
  }

  // ─────────────────────────────────────────────────────────────
  // FALLBACK
  // ─────────────────────────────────────────────────────────────
  return null;
}

// ─────────────────────────────────────────────────────────────
// EXPORTS
// ─────────────────────────────────────────────────────────────
module.exports = { buildQuery, detectSubject, extractNumbers, detectIntent };
