import React from 'react'
import './AppIcon.css'

const marks = new Map([
  ['studio.todo', ['#cdfc5f', 'm3 6 2 2 4-4m-6 9 2 2 4-4m-6 9 2 2 4-4M13 6h8m-8 7h8m-8 7h8']],
  ['example.counter', ['#bce1ff', 'M9 3 6 21M18 3l-3 18M4 9h17M3 15h17']]
])

// Catalog manifests have no image field. Keep artwork local to Studio.
export default function AppIcon({ app }) {
  const [background, path] = marks.get(app.id) ?? ['#e4defc']
  return (
    <span className="studio-app-icon" aria-hidden="true" style={{ background }}>
      {path ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round">
          <path d={path} />
        </svg>
      ) : Array.from(app.name)[0]}
    </span>
  )
}
