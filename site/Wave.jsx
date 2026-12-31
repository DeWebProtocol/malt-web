import React, { useEffect, useRef } from 'react'
import Icon from './Icon.jsx'

// Project a sheet of points onto the hero. Draw once at a fixed resolution so
// the spacing and marker positions stay in sync at every viewport size.
function draw(canvas) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(2, 0, 0, 2, 0, 0)
  ctx.clearRect(0, 0, 900, 600)
  const { sin, cos, exp, PI } = Math
  for (let row = 0; row <= 115; row++) {
    const v = row / 115
    const color = 'hsl(' + (248 + 19 * sin(6 * v)) + ' 96% ' + (55 + 12 * cos(10 * v)) + '%)'
    ctx.fillStyle = ctx.strokeStyle = color
    ctx.beginPath()
    for (let column = 0; column <= 225; column++) {
      const u = column / 225
      const x = u * 960 - 30 + 82 * sin(v * PI) * sin(u * 6.5)
      const y =
        326 +
        182 * v +
        55 * sin(u * 9 - 4 * v) -
        (220 + 70 * cos(v * 6)) * exp(-((u - 0.82 + 0.39 * v) ** 2) / 0.038) +
        58 * cos(8 * u + v * 5) -
        215 * u ** 6
      ctx.lineTo(x, y)
      const r = 0.75 + 0.75 * v + 0.27 * sin(u * 11 + v * 3)
      ctx.globalAlpha = 0.5 + 0.4 * v
      ctx.fillRect(x - r / 2, y - r / 2, r, r)
    }
    ctx.lineWidth = 0.7
    ctx.globalAlpha = 0.16 + 0.21 * sin(v * PI)
    ctx.stroke()
  }
}

export default function Wave() {
  const canvas = useRef(null)
  useEffect(() => draw(canvas.current), [])
  return (
    <div className="wave" aria-hidden="true">
      <canvas ref={canvas} width="1800" height="1200" />
      {['cube', 'layers', 'shield'].map((icon, i) => (
        <div className={'pin pin-' + icon} key={icon}>
          <span>
            <Icon name={icon} size={17} />
            {['Root CID', 'ProofList', 'Verified'][i]}
          </span>
        </div>
      ))}
    </div>
  )
}
