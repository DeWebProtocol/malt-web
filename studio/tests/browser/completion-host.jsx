import React from 'react'
import { createRoot } from 'react-dom/client'
import CompletionDialog from '../../src/components/CompletionDialog.jsx'
import { authorizeCompletion, digest, enrollApprovalKey } from '../../src/apps/approval-key.mjs'
import { parseCompletion } from '../../src/apps/completion-review.mjs'
import '../../src/style.css'
import '../../src/console.css'

// Keep enrollment and approval in the browser. Substitute the snapshot
// and the publication result so this test needs no account or Gateway.
const day = '2027-01-02'
const title = 'Review \u202e<b>layout</b>'
const task = {id:'leaf',title,completed:false}
const header = {day,timeZone:'UTC'}
const row = {id:'leaf',title,status:'pending'}
const tail = {id:'other',title:'Another task',status:'done'}
const edits = [
  {path:'tasks/leaf.json',before:task,after:{...task,completed:true,completedOn:day}},
  {path:'tickets/0.json',before:[header,row,tail],after:[header,{...row,status:'done'},tail]}
]
let key
function beginAgentReview(signal) {
  const base = {
    account:'operator',principal:'author',service:location.origin,bucket:'demo',
    request:crypto.randomUUID(),zone:'UTC',expires:Date.now()+600000,
    version:'0.0.1',release:'release',commit:'base-commit',root:'root',revision:1
  }
  let fingerprint
  return {
    base, enrolled:!!key,
    async enroll() {
      key = await enrollApprovalKey(base.account,signal)
    },
    async inspect(text) {
      const intent = parseCompletion(text,base)
      fingerprint = await digest({base,intent,day,edits})
      return {title,intent,edits,day,fingerprint,signer:'test-signer'}
    },
    async approve(value) {
      if (!fingerprint || fingerprint !== value) throw new Error('STALE_APPROVAL')
      await authorizeCompletion(key,value,signal)
      return {status:'published',request:base.request,commit:'verified-commit',root:'updated',
        branch:'main',main:'verified-commit'}
    }
  }
}
createRoot(document.getElementById('app')).render(
  <main className="malt-app"><CompletionDialog model={{beginAgentReview}} /></main>
)
