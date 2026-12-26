import React, { Fragment } from 'react'
import { observer } from 'mobx-react-lite'

import { useModel } from '../state/store.js'
import { createObsidianWorkspaceModel } from './ObsidianWorkspaceModel.js'

export default observer(function ObsidianWorkspace(props) {
  const model = useModel(createObsidianWorkspaceModel, props)
  return (
    <>
      <div className="obs-app">
        <header>
          <img src={model.logo} alt="MALT" width="86" />
          <b>Studio</b>
          <span className="divider">/</span>
          <b className="product">Obsidian</b>
          {model.state && !model.needsCode ? (
            <span className="right">
              {!model.pollError ? <span className="dot" /> : null}
              {model.pollError ? '正在重试' : '本机已连接'}
              {' · '}
              {model.state.Owner}
            </span>
          ) : null}
        </header>
        {!model.meta || model.needsCode || !model.state ? (
          <main className="connect">
            <h1>连接 MALT Sync</h1>
            {!model.meta ? (
              <Fragment>
                <p>
                  先启动 MALT Sync 桌面客户端。请在本机窗口核对账户和 Bucket，再创建或连接
                  Vault。网页不会转交你的登录信息。
                </p>
                <a href="http://127.0.0.1:43147/?app=obsidian" rel="noreferrer">
                  打开本机 Studio ↗
                </a>
                <p>如果更改过端口，请使用客户端显示的地址。</p>
              </Fragment>
            ) : model.needsCode ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  model.task(() => model.refresh())
                }}
              >
                <label>
                  输入本机实例目录中 studio-code.txt 的连接码
                  <input
                    type="password"
                    disabled={model.loading}
                    autoComplete="off"
                    required
                    value={model.code}
                    onChange={(event) => {
                      model.code = event.currentTarget.value
                    }}
                  />
                </label>
                <button disabled={model.loading} className="primary">
                  连接本机
                </button>
                {model.dirty ? (
                  <label>
                    未保存的草稿，可先复制备份
                    <textarea readOnly value={model.draft} />
                  </label>
                ) : null}
              </form>
            ) : (
              <button
                disabled={model.loading}
                onClick={(event) => {
                  model.task(() => model.refresh())
                }}
              >
                {model.loading ? '正在核对版本…' : '重新连接'}
              </button>
            )}
            {model.error ? <p role="alert">{model.error}</p> : null}
          </main>
        ) : (
          <main inert={!!model.dialog}>
            <div className="heading">
              <div>
                <small>OBSIDIAN · 加密 BUCKET</small>
                <h1>{model.state.Name}</h1>
              </div>
              <div className="actions">
                <button
                  disabled={model.loading || model.dirty}
                  onClick={(event) => {
                    model.task(() => model.refresh(true))
                  }}
                >
                  刷新
                </button>
                <button
                  disabled={model.loading || model.dirty}
                  className="primary"
                  onClick={(event) => {
                    model.openDialog('create')
                  }}
                >
                  ＋ 新建 Vault
                </button>
              </div>
            </div>
            {(model.error || model.pollError) && !model.dialog ? (
              <div role="alert">{model.error || model.pollError}</div>
            ) : null}
            {!model.current ? (
              <div className="welcome">
                <h2>在这里创建第一个 Vault</h2>
                <p>每个笔记库都有独立的文件树，可以分别连接到 Obsidian。</p>
              </div>
            ) : (
              <div className="shell">
                <aside>
                  <small>
                    {'笔记库　'}
                    {model.vaults.length}
                  </small>
                  {model.vaults.map((v) => (
                    <button
                      key={v.ID}
                      aria-pressed={model.current.ID === v.ID}
                      disabled={model.loading || model.dirty}
                      className="item"
                      onClick={(event) => {
                        model.choose(v.ID)
                      }}
                    >
                      <span className="glyph">
                        <svg viewBox="0 0 24 24" width="20" fill="none" stroke="currentColor" strokeWidth="1.7">
                          <path d="M3 5Q9 3 12 6Q16 3 21 5V20Q16 18 12 21Q9 18 3 20ZM12 6V21" />
                        </svg>
                      </span>
                      <span>
                        {v.Name}
                        <small>
                          {v.Devices?.length || 0}
                          {' 台设备'}
                        </small>
                      </span>
                    </button>
                  ))}
                  <details>
                    <summary>应用版本 · r{model.state.Revision}</summary>
                    <small>Bucket ID</small>
                    <code>{model.state.Bucket}</code>
                    <small>应用 Root</small>
                    <code>{model.state.Root}</code>
                  </details>
                </aside>
                <article>
                  <div className="heading">
                    <div>
                      <h2>{model.current.Name}</h2>
                      <small>
                        {model.paths.length}
                        {' 个文件　·　'}
                        {model.shorten(model.current.Root)}
                      </small>
                    </div>
                    <div className="actions">
                      <button
                        disabled={model.loading || model.dirty}
                        onClick={(event) => {
                          model.openDialog('rename')
                        }}
                      >
                        重命名
                      </button>
                      <button disabled={model.loading || model.dirty} onClick={model.openPair} className="dark">
                        连接桌面插件
                      </button>
                    </div>
                  </div>
                  <div className="library">
                    <section className="index">
                      <button
                        disabled={model.loading || model.dirty}
                        className="new"
                        onClick={(event) => {
                          model.openDialog('note')
                        }}
                      >
                        ＋ 新建笔记
                      </button>
                      {model.paths.map((p) => (
                        <button
                          key={p}
                          aria-pressed={p === model.path}
                          disabled={model.loading || model.dirty}
                          className="file"
                          onClick={(event) => {
                            model.show(p)
                          }}
                        >
                          {p}
                        </button>
                      ))}
                    </section>
                    {model.path ? (
                      <section className="editor">
                        <h3>{model.path}</h3>
                        {model.text ? (
                          <Fragment>
                            <textarea
                              ref={model.editorRef}
                              spellCheck="false"
                              aria-label="Markdown 正文"
                              readOnly={model.editorLocked}
                              onCompositionEnd={model.finishComposition}
                              placeholder="输入 Markdown…"
                              value={model.draft}
                              onBlur={model.finishComposition}
                              onCompositionStart={(event) => {
                                model.composing = true
                              }}
                              onInput={(event) => {
                                model.draft = event.currentTarget.value
                              }}
                            />
                            {model.outdated ? (
                              <p role="alert">远端版本有变化，草稿仍保留在此处。复制草稿后放弃修改并刷新。</p>
                            ) : null}
                            <div className="actions">
                              <small>{model.dirty ? '本地草稿' : '已验证'}</small>
                              {model.dirty ? (
                                <button
                                  disabled={model.loading || model.composing}
                                  onClick={(event) => {
                                    model.show(Object.hasOwn(model.files, model.path) ? model.path : '')
                                    model.task(() => model.refresh(true))
                                  }}
                                >
                                  放弃修改
                                </button>
                              ) : null}
                              <button
                                disabled={!model.dirty || model.loading || model.composing || model.outdated}
                                onClick={model.save}
                                className="primary"
                              >
                                保存并同步
                              </button>
                            </div>
                          </Fragment>
                        ) : (
                          <p>
                            {'已验证附件 · '}
                            {model.attachmentSize}
                            {' 字节。请在 Obsidian 中打开。'}
                          </p>
                        )}
                      </section>
                    ) : (
                      <section className="welcome">
                        <h3>还没有笔记</h3>
                        <p>从本机插件上传，或直接新建一份 Markdown。</p>
                      </section>
                    )}
                  </div>
                  <div className="devices">
                    <small>已连接的设备</small>
                    {!model.current.Devices?.length ? <span>暂无</span> : null}
                    {model.current.Devices?.map((d) => (
                      <button
                        key={d}
                        disabled={model.loading}
                        onClick={(event) => {
                          model.revoke(d)
                        }}
                      >
                        {d.slice(65)}
                        {' · 断开'}
                      </button>
                    ))}
                  </div>
                </article>
              </div>
            )}
            <footer>
              <span>端到端加密　·　内容和文件名仅在本机解密</span>
              <span role="status">
                {model.loading ? '正在核对…' : model.status || '已核对 · r' + model.state.Revision}
              </span>
            </footer>
          </main>
        )}
        {model.dialog ? (
          <div
            className="shade"
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              !model.loading && (model.dialog = model.pair = '')
            }}
          >
            <form
              role="dialog"
              aria-modal="true"
              className="popup"
              onSubmit={(event) => {
                event.preventDefault()
                model.submit(event)
              }}
            >
              <h2>
                {
                  { create: '新建 Vault', rename: '重命名 Vault', note: '新建笔记', pair: '连接桌面插件' }[
                    model.dialog
                  ]
                }
              </h2>
              {model.dialog === 'pair' ? (
                <Fragment>
                  <p>
                    在「{model.current.Name}」对应的本地 Vault 中启用 MALT Sync，打开插件设置，粘贴一次性配对码。10
                    分钟内有效。
                  </p>
                  <input
                    ref={model.dialogInputRef}
                    aria-label="配对码"
                    value={model.pair}
                    readOnly
                    onFocus={(event) => {
                      event.target.select()
                    }}
                  />
                  <p>首次同步会合并两侧文件。不同内容的同名文件需手动处理。</p>
                </Fragment>
              ) : (
                <label>
                  {model.dialog === 'note' ? '相对路径，例如 论文/提纲.md' : '笔记库名称'}{' '}
                  <input
                    ref={model.dialogInputRef}
                    required
                    maxLength="96"
                    disabled={model.loading}
                    value={model.name}
                    onChange={(event) => {
                      model.name = event.currentTarget.value
                    }}
                  />
                </label>
              )}
              {model.error ? <p role="alert">{model.error}</p> : null}
              <div className="actions">
                <button
                  type="button"
                  disabled={model.loading}
                  onClick={(event) => {
                    model.dialog = ''
                    model.pair = ''
                    model.error = ''
                  }}
                >
                  关闭
                </button>
                {model.dialog === 'pair' ? (
                  <button type="button" disabled={!model.pair} onClick={model.copyPair} className="primary">
                    复制配对码
                  </button>
                ) : (
                  <button disabled={model.loading || !model.name.trim()} className="primary">
                    确认
                  </button>
                )}
              </div>
            </form>
          </div>
        ) : null}
      </div>
    </>
  )
})
