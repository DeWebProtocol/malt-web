import React, { useEffect, useState } from 'react'
import { getIcon } from '../apps/packages.mjs'
import './AppIcon.css'

export default function AppIcon({ app }) {
  const { iconSha256 } = app
  const { name } = app.manifest ?? app.pkg?.manifest ?? app
  const [image, setImage] = useState(null)
  useEffect(() => {
    if (!iconSha256) return
    const controller = new AbortController()
    let url
    getIcon(iconSha256, controller.signal).then(blob => {
      if (controller.signal.aborted) return
      url = URL.createObjectURL(blob)
      setImage({ iconSha256, url })
    }).catch(() => {
      // Missing or corrupt artwork must not block opening an app.
      if (!controller.signal.aborted) setImage(null)
    })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [iconSha256])

  return (
    <span className="studio-app-icon" aria-hidden="true">
      {image && image.iconSha256 === iconSha256
        ? <img src={image.url} alt="" onError={() => setImage(null)} />
        : Array.from(name)[0]}
    </span>
  )
}
