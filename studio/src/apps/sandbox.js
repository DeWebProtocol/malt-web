import defaults from '../../../studio-apps/dev/skin.css?raw'
import bootstrap from './frame-bootstrap.js?raw'

export function sandboxDocument(session) {
  const nonce = crypto.randomUUID()
  const policy =
    "default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'unsafe-inline'; " +
    "style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'"
  // Keep the exact rendering of pre-store packages on their old contract.
  const skin = session.source === 'embedded' ? '' : '<style>' + defaults + '</style>'
  // Give relative fragments a document-local base before the policy disallows
  // later base declarations. No app markup runs before the policy is in force.
  const documentSource =
    '<!doctype html><meta charset="utf-8"><base href="about:srcdoc">' +
    '<meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '">' +
    skin +
    '<script data-token="' +
    nonce +
    '">' +
    bootstrap +
    '<\/script>' +
    session.pkg.html

  return { nonce, documentSource }
}

export function externalDestination(value) {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    !/^https:\/\//i.test(value) ||
    /[\s\\\u0000-\u001f\u007f]/u.test(value)
  )
    return null
  try {
    const url = new URL(value)
    if (url.username || url.password || url.protocol !== 'https:' || url.href.length > 2048) return null
    return url
  } catch {
    return null
  }
}

// Accept one transferred port, from this initial opaque document only.
export function bindSandbox(frame, nonce, attach, onBlocked) {
  let runtime
  let loaded = false
  let closed = false
  function connect(event) {
    if (
      closed ||
      runtime ||
      event.source !== frame.contentWindow ||
      event.origin !== 'null' ||
      event.data !== nonce ||
      event.ports.length !== 1
    )
      return
    window.removeEventListener('message', connect)
    runtime = attach(event.ports[0])
  }
  function block() {
    if (closed) return
    close()
    onBlocked()
  }
  function load() {
    if (loaded) block()
    loaded = true
  }
  function violation(event) {
    if (
      event.effectiveDirective === 'frame-src' &&
      event.disposition === 'enforce' &&
      (event.target === document || event.target === frame)
    )
      block()
  }
  function close() {
    closed = true
    window.removeEventListener('message', connect)
    document.removeEventListener('securitypolicyviolation', violation)
    frame.removeEventListener('load', load)
    runtime?.close()
  }
  window.addEventListener('message', connect)
  document.addEventListener('securitypolicyviolation', violation)
  frame.addEventListener('load', load)
  return { close, sync: () => runtime?.sync() }
}
