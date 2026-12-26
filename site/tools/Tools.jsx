import React, { useReducer, useState, useEffect } from 'react'
import { createResolve, createVerify } from './controllers.mjs'

function useController(create, base) {
  const [, notify] = useReducer((n) => n + 1, 0)
  return useState(() => create({ base, notify }))[0]
}

function Field({ controller, name, label, rows }) {
  const Input = rows ? 'textarea' : 'input'
  return (
    <label>
      <span>{label}</span>
      <Input
        value={controller.state[name]}
        disabled={controller.state.busy}
        autoComplete="off"
        rows={rows}
        spellCheck={false}
        onChange={(e) => controller.reset({ [name]: e.target.value })}
      />
    </label>
  )
}

function Heading({ eyebrow, title, verification, labels }) {
  return (
    <div className="malt-tool__head">
      <div>
        <p className="malt-tool__eyebrow">{eyebrow}</p>
        <h2 id="tool-title">{title}</h2>
      </div>
      <span role="status" className={'malt-tool__status' + (verification?.valid ? ' is-valid' : '')}>
        {!verification ? 'idle' : labels[verification.valid ? 0 : 1]}
      </span>
    </div>
  )
}

export function Verify({ base }) {
  const tool = useController(createVerify, base)
  useEffect(tool.restore, [tool])
  const { verification, busy, imported, selected, confirmed, requestInput, resultInput, error } = tool.state
  return (
    <section className="malt-tool" aria-labelledby="tool-title">
      <Heading
        eyebrow="Typed authentication"
        title="Verify"
        verification={verification}
        labels={['selected query verified', 'not verified']}
      />
      <div className="malt-tool__grid is-single">
        <label>
          <span>Import Console proof JSON (read locally)</span>
          <input type="file" accept=".json,application/json" disabled={busy} onChange={tool.importProof} />
        </label>
        {imported.length > 1 && (
          <label>
            <span>Imported query</span>
            <select value={selected} disabled={busy} onChange={(e) => tool.selectPair(Number(e.target.value))}>
              {imported.map((pair, i) => (
                <option key={pair.name} value={i}>
                  {pair.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <Field
          controller={tool}
          name="requestInput"
          label="Expected request JSON — confirm the root and query"
          rows={10}
        />
        <Field controller={tool} name="resultInput" label="Untrusted authentication result JSON" rows={14} />
        <label>
          <span>
            <input
              checked={confirmed}
              onChange={(e) => tool.confirm(e.target.checked)}
              disabled={busy}
              type="checkbox"
            />{' '}
            I have checked that the request contains my intended root and query.
          </span>
        </label>
      </div>
      <div className="malt-tool__actions">
        <button
          disabled={busy || !confirmed || !requestInput.trim() || !resultInput.trim()}
          onClick={tool.runVerify}
        >
          Verify locally
        </button>
      </div>
      <p className="malt-tool__note">
        Imported requests are untrusted. The local verifier checks only the selected query against the root you
        confirm. It does not establish freshness, verify other imported queries, or check downloaded payload bytes.
      </p>
      {error && (
        <p role="alert" className="malt-tool__error">
          {error}
        </p>
      )}
      {verification && (
        <div className="malt-tool__result">
          <p>
            {verification.valid
              ? 'The selected authentication query is valid.'
              : 'Verification failed: ' + (verification.error || 'rejected')}
          </p>
        </div>
      )}
    </section>
  )
}

export function Resolve({ base }) {
  const tool = useController(createResolve, base)
  const { verification, result, error, busy } = tool.state
  return (
    <section className="malt-tool" aria-labelledby="tool-title">
      <Heading
        eyebrow="MALT Gateway"
        title="Resolve"
        verification={verification}
        labels={['proof verified', 'invalid']}
      />
      <div className="malt-tool__grid">
        <Field controller={tool} name="baseURL" label="Gateway URL" />
        <Field controller={tool} name="root" label="Root" />
        <Field controller={tool} name="stepsInput" label="Label steps (base64 JSON array)" rows={4} />
      </div>
      <div className="malt-tool__actions">
        <button disabled={busy} onClick={tool.run}>
          Resolve and verify
        </button>
        <button disabled={busy || !verification?.valid || !result?.result} onClick={tool.sendToVerifier}>
          Verify page
        </button>
      </div>
      {error && (
        <p role="alert" className="malt-tool__error">
          {error}
        </p>
      )}
      {result && (
        <div className="malt-tool__result">
          <dl>
            <div>
              <dt>Endpoint</dt>
              <dd>{result.endpoint}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{result.status}</dd>
            </div>
            {result.result?.resolved && (
              <div>
                <dt>Target</dt>
                <dd>{result.result.resolved}</dd>
              </div>
            )}
            <div>
              <dt>Local verification</dt>
              <dd>valid: proof verified locally</dd>
            </div>
          </dl>
          <div className="malt-tool__panel">
            <h3>Authentication result</h3>
            <pre>{JSON.stringify(result.result, null, 2)}</pre>
          </div>
        </div>
      )}
    </section>
  )
}
