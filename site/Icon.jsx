import React from 'react'

const shapes = {
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c-5 5-5 15 0 20 5-5 5-15 0-20Z',
  external: 'M5 19 19 5M6 5h13v13',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  lock: 'M5 10h14v11H5ZM8 10V7a4 4 0 1 1 8 0v3m4 4v3',
  code: 'm7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  person: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2Z',
  cloud: 'M6 19a5 5 0 1 1 .5-10A6.5 6.5 0 0 1 19 10a4.5 4.5 0 0 1-.5 9Z',
  device: 'M3 4h18v13H3zM8 21h8m-4-4v4',
  storage: 'M21 6a9 3.5 0 1 1-18 0 9 3.5 0 1 1 18 0v12a9 3.5 0 0 1-18 0V6m0 6a9 3.5 0 0 0 18 0',
  server: 'M3 3h18v7H3zM3 14h18v7H3zM7 6.5h.5M7 17.5h.5',
  note: 'M5 3h14v14l-4 4H5ZM15 21v-5h4M9 8h6m-6 4h5',
  tasks: 'm2 6 2 2 4-5m-6 9 2 2 4-5m-6 9 2 2 4-5m4-9h9m-9 6h9m-9 6h9',
  photo: 'M3 3h18v18H3zM3 17l6-6 4 4 3-3 5 5M16 8h.01',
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
