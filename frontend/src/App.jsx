import React from 'react'
import { Routes, Route, NavLink } from 'react-router-dom'
import { ToastProvider } from './ToastContext'
import Dashboard      from './pages/Dashboard'
import Students       from './pages/Students'
import AttendancePage from './pages/AttendancePage'
import MarksPage      from './pages/MarksPage'
import ExamMarksPage  from './pages/ExamMarksPage'
import QueryAssistant from './pages/QueryAssistant'

const NAV = [
  {
    section: 'Overview',
    items: [
      { to: '/',          icon: '📊', label: 'Dashboard'       },
    ],
  },
  {
    section: 'Data',
    items: [
      { to: '/students',   icon: '🎓', label: 'Students'        },
      { to: '/attendance', icon: '📅', label: 'Attendance'      },
      { to: '/marks',      icon: '📝', label: 'Marks'           },
      { to: '/exammarks',  icon: '🏆', label: 'Exam Marks / CGPA' },
    ],
  },
  {
    section: 'Analysis',
    items: [
      { to: '/query',      icon: '🔍', label: 'Query Assistant' },
    ],
  },
]

const PAGE_META = {
  '/':          { title: 'Dashboard',           desc: 'Overview of student performance & attendance'  },
  '/students':  { title: 'Students',            desc: 'All registered students in the system'         },
  '/attendance':{ title: 'Attendance',          desc: 'Attendance records across all subjects'        },
  '/marks':     { title: 'Marks',               desc: 'Subject marks with grades'                     },
  '/exammarks': { title: 'Exam Marks & CGPA',   desc: 'CAT1 · CAT2 · FAT · Internal · CGPA Report'   },
  '/query':     { title: 'Query Assistant',      desc: 'Natural language & prebuilt SQL queries'       },
}

function Sidebar() {
  return (
    <aside className="sidebar">
      <div className="sidebar-logo">
        <h1>📚 Student Dashboard</h1>
        <div className="subtitle">DBMS Academic Project</div>
      </div>
      <nav className="sidebar-nav">
        {NAV.map(sec => (
          <React.Fragment key={sec.section}>
            <div className="nav-section-label">{sec.section}</div>
            {sec.items.map(item => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              >
                <span className="nav-icon">{item.icon}</span>
                {item.label}
              </NavLink>
            ))}
          </React.Fragment>
        ))}
      </nav>
      <div className="sidebar-footer">MySQL • Express • React</div>
    </aside>
  )
}

function PageWrapper({ path, children }) {
  const meta = PAGE_META[path] || { title: 'Page', desc: '' }
  return (
    <>
      <div className="page-header">
        <div className="page-title">
          <h2>{meta.title}</h2>
          <p>{meta.desc}</p>
        </div>
        <div className="header-badge"><span>🗃️</span> DBMS Project</div>
      </div>
      <div className="page-body">{children}</div>
    </>
  )
}

export default function App() {
  return (
    <ToastProvider>
      <div className="app-layout">
        <Sidebar />
        <div className="main-content">
          <Routes>
            <Route path="/"          element={<PageWrapper path="/"><Dashboard /></PageWrapper>} />
            <Route path="/students"  element={<PageWrapper path="/students"><Students /></PageWrapper>} />
            <Route path="/attendance"element={<PageWrapper path="/attendance"><AttendancePage /></PageWrapper>} />
            <Route path="/marks"     element={<PageWrapper path="/marks"><MarksPage /></PageWrapper>} />
            <Route path="/exammarks" element={<PageWrapper path="/exammarks"><ExamMarksPage /></PageWrapper>} />
            <Route path="/query"     element={<PageWrapper path="/query"><QueryAssistant /></PageWrapper>} />
          </Routes>
        </div>
      </div>
    </ToastProvider>
  )
}
