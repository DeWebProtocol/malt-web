import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { build } from 'vite'

test('review a single task and require a fresh user-verified device assertion', {timeout:60000}, async t => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'})
  t.after(() => browser.close())
  const result = await build({
    configFile:false, logLevel:'error', define:{'process.env.NODE_ENV':'"production"'},
    build:{write:false,lib:{entry:'tests/browser/completion-host.jsx',formats:['es']}}
  })
  const {output} = Array.isArray(result) ? result[0] : result
  const page = await browser.newPage({locale:'en-US',viewport:{width:1140,height:840}})
  page.setDefaultTimeout(10000)
  const unexpected = []
  page.on('pageerror', e => unexpected.push(e.message))
  await page.route('**/*', route => {
    if (route.request().url() === 'https://studio.example/')
      return route.fulfill({contentType:'text/html',body:'<!doctype html><div id="app"></div>'})
    unexpected.push(route.request().url())
    return route.abort()
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const {authenticatorId} = await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{
    protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,
    automaticPresenceSimulation:true,isUserVerified:true
  }})
  await page.goto('https://studio.example/')
  await page.addStyleTag({content:output.find(o => o.fileName.endsWith('.css')).source})
  await page.addScriptTag({type:'module',content:output.find(o => o.isEntry).code})

  const byId = id => page.getByTestId(id)
  const click = id => byId(id).click()
  const dialog = page.getByRole('dialog')
  async function preview() {
    const request = await byId('challenge').textContent()
    assert.ok(await byId('inspect').isDisabled())
    await byId('proposal').fill(JSON.stringify({request,bucket_id:'demo',root:'root',
      action:'complete',app:'studio.todo',expected:false,task:'leaf',project:'project'}))
    await click('inspect')
    await byId('approve').waitFor()
    return request
  }

  await click('agent-approval')
  await click('enroll')
  const abandoned = await byId('challenge').textContent()
  await dialog.getByRole('button',{name:'Close',exact:true}).click()
  await page.locator('.completion-dialog dd').first().waitFor({state:'detached'})
  await click('agent-approval')
  const dismissed = await preview()
  assert.notEqual(dismissed,abandoned)
  await page.keyboard.press('Escape')
  await page.locator('.completion-dialog dd').first().waitFor({state:'detached'})
  assert.deepEqual(unexpected,[])
  await click('agent-approval')
  const first = await preview()
  assert.notEqual(first,dismissed)
  assert.equal(await dialog.locator('h3').textContent(),'Review \\u202e<b>layout</b>')
  assert.equal(await dialog.locator('h3 b').count(),0)
  const changes = dialog.locator('.completion-edit')
  assert.equal(await changes.count(),2)
  const values = async section => (await section.locator('pre:visible').allTextContents()).map(v => JSON.parse(v))
  assert.deepEqual(await values(changes.first()),[{completed:false},{completed:true,completedOn:'2027-01-02'}])
  const [before,after] = await values(changes.last())
  assert.deepEqual(before.map(row => row.status),['pending'])
  assert.deepEqual(after.map(row => row.status),['done'])
  await changes.last().locator('summary').click()
  const [,full] = await values(changes.last().locator('details'))
  assert.deepEqual(full.map(row => row.id ?? row.day),['2027-01-02','leaf','other'])
  await dialog.locator('.completion-binding summary').click()
  assert.match(await dialog.innerText(),/base-commit/)
  for (const [locale,gateway,bucket,root] of [
    ['zh-CN','网关','存储桶','根标识'],['ko','게이트웨이','버킷','루트'],
    ['ja','ゲートウェイ','バケット','ルート'],['en','Gateway','Bucket','Root']
  ]) {
    await page.evaluate(value=>{
      localStorage.setItem('studio.language',value)
      window.dispatchEvent(new Event('studio-language'))
    },locale)
    for (const label of [gateway,bucket,root]) await dialog.locator('dt').filter({hasText:new RegExp('^'+label+'$')}).waitFor()
    assert.ok((await dialog.innerText()).includes(first))
    assert.ok(await byId('approve').isEnabled())
  }
  await page.setViewportSize({width:390,height:810})
  assert.ok(await dialog.locator('article').evaluate(el => el.scrollWidth <= el.clientWidth))

  // Even an enrolled key cannot approve an assertion missing user
  // verification. A rejected request must leave no button for resubmission.
  await cdp.send('WebAuthn.setResponseOverrideBits',{authenticatorId,isBadUV:true})
  await click('approve')
  await dialog.getByRole('alert').waitFor()
  assert.equal(await byId('outcome').count(),0)
  assert.equal(await byId('approve').count(),0)
  await dialog.getByRole('button',{name:'Close',exact:true}).click()
  await page.locator('.completion-dialog dd').first().waitFor({state:'detached'})

  await cdp.send('WebAuthn.setResponseOverrideBits',{authenticatorId,isBadUV:false})
  await click('agent-approval')
  const second = await preview()
  assert.notEqual(first,second)
  let assertions = 0
  cdp.on('WebAuthn.credentialAsserted',() => assertions++)
  await byId('approve').evaluate(button => button.click())
  assert.ok(await byId('approve').isEnabled())
  await click('approve')
  const outcome = byId('outcome')
  assert.equal(await outcome.getAttribute('data-status'),'published')
  assert.equal(await outcome.getByText('verified-commit',{exact:true}).count(),1)
  assert.ok((await outcome.innerText()).includes(second))
  assert.equal(assertions,1)
  assert.deepEqual(unexpected,[])
})
