import React from 'react'
import { createRoot } from 'react-dom/client'
import { AccessTokens } from '../../src/components/Access.jsx'
import Sharing from '../../src/components/Members.jsx'
import '../../src/style.css'
import '../../src/console.css'

const account = 'usr_sample'
const buckets = [{id:'bucket_demo',name:'Design review',state:'active',role:'owner'}]

createRoot(document.getElementById('app')).render(
  <main className="malt-app">
    <div className="malt-app__account-panel">
      <div className="profile-sections">
        <AccessTokens account={account} buckets={buckets} />
        <Sharing account={account} buckets={buckets} reload={() => {}} />
      </div>
    </div>
  </main>
)
