import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { build } from 'vite'

test('manage a reader and an invitation without exposing a bearer to the document', {timeout:60000}, async t => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'})
  t.after(() => browser.close())
  const result = await build({
    configFile:false, logLevel:'error', define:{'process.env.NODE_ENV':'"production"'},
    build:{write:false,lib:{entry:'tests/browser/access-host.jsx',formats:['es']}}
  })
  const {output} = Array.isArray(result) ? result[0] : result
  const page = await browser.newPage({locale:'en-US',viewport:{width:1140,height:760}})
  page.setDefaultTimeout(7000)
  const unexpected = []
  page.on('pageerror', e => unexpected.push(e.message))
  let tokens = [], invitations = []
  const secret = 'maltro.sample.only_for_testing'
  await page.route('**/*', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/') return route.fulfill({contentType:'text/html',body:'<!doctype html><div id="app"></div>'})
    if (path === '/api/v1/profile') return route.fulfill({json:{user:{id:'usr_sample'}}})
    if (path === '/api/v1/profile/access-tokens') {
      if (request.method() === 'POST') {
        const credential = {...request.postDataJSON(),id:'sample',role:'reader',expires_at:'2030-01-01T00:00:00Z'}
        tokens = [credential]
        return route.fulfill({status:201,json:{credential,token:secret}})
      }
      return route.fulfill({json:{tokens}})
    }
    if (path === '/api/v1/profile/access-tokens/sample' && request.method() === 'DELETE') {
      tokens = []
      return route.fulfill({status:204})
    }
    if (path === '/api/v1/buckets/bucket_demo/invitations') {
      if (request.method() === 'POST') {
        const invite = {...request.postDataJSON(),id:'invite',bucket_id:'bucket_demo',status:'pending',expires_at:'2030-01-02'}
        invitations = [invite]
        return route.fulfill({status:201,json:invite})
      }
      return route.fulfill({json:{invitations}})
    }
    unexpected.push(path)
    return route.abort()
  })
  await page.goto('https://studio.example/')
  await page.addStyleTag({content:output.find(o => o.fileName.endsWith('.css')).source})
  await page.addScriptTag({type:'module',content:output.find(o => o.isEntry).code})
  const click = name => page.getByRole('button',{name,exact:true}).click()
  await click('Manage tokens')
  await page.getByLabel('Label',{exact:true}).fill('Weekly report')
  await click('Create read token')
  await page.getByText('Save this credential now').waitFor()
  assert.equal(tokens[0].bucket_id,'bucket_demo')
  assert.ok(!(await page.content()).includes(secret))
  const download = page.waitForEvent('download')
  await click('Download JSON')
  assert.equal((await download).suggestedFilename(),'malt-reader.json')
  await click('Dismiss')
  await page.getByLabel('Manage',{exact:true}).selectOption('bucket_demo')
  await click('Manage access')
  await page.getByLabel('Recipient account ID').fill('usr_visitor')
  await click('Invite for 7 days')
  await page.getByText('usr_visitor').waitFor()
  assert.equal(invitations[0].role,'reader')
  for (const width of [1140,360]) {
    await page.setViewportSize({width,height:900})
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (process.env.STUDIO_ACCESS_SCREENSHOTS)
      await page.screenshot({path:process.env.STUDIO_ACCESS_SCREENSHOTS+'/sharing-'+width+'.png',fullPage:true})
  }
  await click('Revoke')
  await click('Revoke now')
  await page.getByText('No active tokens.').waitFor()
  assert.deepEqual(tokens,[])
  assert.deepEqual(unexpected,[])
})
