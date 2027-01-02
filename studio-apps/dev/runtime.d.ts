/** Host-side boundary for the published Studio SDK. Never send an adapter or its snapshot wholesale. */
export type JSONValue = string | boolean | number | null | JSONValue[] | { [key: string]: JSONValue }
export type Change =
  { path: string; value: JSONValue; delete?: never } | { path: string; delete: true; value?: never }
export type Commit = { type: 'commit'; id: string; root: string; changes: Change[] }
export type AppMessage =
  | (Commit & { baseId?: string })
  | { type: 'editing'; value: boolean }
  | { type: 'openExternal'; id: string; url: string }
  | { type: 'notify'; id: string; text: string }
export type Failure = 'READ_ONLY' | 'BUSY' | 'STALE_SNAPSHOT' | 'INVALID_CHANGE' | 'LIMIT_EXCEEDED' | 'REJECTED'
export type HostMessage =
  | {
      type: 'sync'
      baseId: string
      locale: 'en' | 'zh-CN' | 'ja' | 'ko'
      name: string
      root: string
      records?: Record<string, JSONValue>
      status: string
      busy: boolean
      writable: boolean
      externalLinks: boolean
      foregroundNotifications: boolean
    }
  | { type: 'result'; id: string; ok: true }
  | { type: 'result'; id: string; ok: false; code: Failure; error: string }
  | { type: 'notificationResult'; id: string; shown: boolean }
  | { type: 'externalResult'; id: string; approved: boolean }

export interface Snapshot {
  approved: boolean
  revision?: string
  locale?: string
  foregroundNotifications?: boolean
  name: string
  root: string
  records: Record<string, JSONValue>
  status: string
  busy?: boolean
  writable: boolean
}

export interface RuntimeAdapter<State extends Snapshot = Snapshot> {
  /** Initially undefined while reading local storage. Revocation closes an active session. */
  snapshot(): State | undefined
  /** Resolve on queue acceptance. A later sync publishes the new verified root. */
  commit?(request: Commit, source: State, signal: AbortSignal): Promise<void>
  editing?(active: boolean): void
  notify?(text: string): boolean
  confirmLink?(url: string, signal: AbortSignal): boolean | Promise<boolean>
}

export type Capability = 'data.read' | 'data.write' | 'session.editing' | 'links.confirm' | 'notifications.foreground'
export function capabilities<S extends Snapshot>(
  state: S | undefined,
  adapter: RuntimeAdapter<S>
): Record<Capability, boolean>
export function attachRuntime<S extends Snapshot>(
  port: MessagePort,
  adapter: RuntimeAdapter<S>
): {
  sync(): void
  close(): void
}
