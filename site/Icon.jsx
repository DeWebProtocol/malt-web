import React from 'react'

const shapes = {
  external: 'M5 19 19 5M6 5h13v13',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  shield:
    'M12 2c3 2.2 6 3 9 3.5v6c0 4.7-4.5 8.6-9 10.5-4.5-1.9-9-5.8-9-10.5v-6C6 5 9 4.2 12 2ZM8.5 12l2.4 2.4 4.9-5',
  key: 'M14 14a6.2 6.2 0 1 0-4-4L2 18v4h5v-3h3v-2h1zM16 8h.01',
  layers: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  cube: 'm12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  puzzle: 'M4 4h5a3 3 0 0 1 6 0h5v5a3 3 0 1 0 0 6v5h-5a3 3 0 0 0-6 0H4v-5a3 3 0 0 1 0-6z',
  terminal: 'M3 5h18v14H3zM7 9l3 3-3 3m6 0h4',
  moon: 'M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  check: 'm4 12 5 5L20 6',
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  close: 'M5 5l14 14M5 19 19 5',
  menu: 'M3 6h18M3 12h18M3 18h18'
}

export default function Icon({ name, size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={shapes[name]} />
    </svg>
  )
}
