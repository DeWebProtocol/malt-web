const identifier = /^[a-zA-Z0-9_-]{1,128}$/
export function resource(value) {
  if (typeof value !== 'string' || !identifier.test(value)) throw new Error('Invalid resource identifier.')
  return value
}

// Account operations always use the browser session, never an app credential.
// Drop error bodies. Even a malformed response may contain a one-time token.
export async function accountRequest(parts, signal, method = 'GET', body, expectedAccount) {
  const path = '/api/v1/' + parts.map(resource).join('/')
  const response = await fetch(path, {
    method, signal, cache:'no-store', redirect:'error', credentials:'same-origin',
    headers: {
      ...(expectedAccount === undefined ? {} : {'X-Malt-Expected-Account':resource(expectedAccount)}),
      ...(body === undefined ? {} : {'Content-Type':'application/json'})
    },
    ...(body === undefined ? {} : {body:JSON.stringify(body)})
  })
  if (!response.ok) throw Object.assign(new Error('Request failed.'), {status:response.status})
  return response.status === 204 ? null : response.json()
}

export function readerFile(value, bucket, gateway) {
  const item = value?.credential
  if (!item || item.bucket_id !== resource(bucket) || item.role !== 'reader' ||
      typeof value.token !== 'string' || !/^maltro\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(value.token) ||
      value.token.split('.')[1] !== resource(item.id)) throw new Error('Unexpected credential.')
  return JSON.stringify({gateway, bucket_id:bucket, token:value.token}) + '\n'
}

export function canDelegate(bucket) {
  return bucket.role === 'owner' && !bucket.encryption && bucket.state === 'active' && !bucket.shared
}

export function validName(name) {
  const parts = name.split('/')
  return parts.length === 2 && parts.every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))
}
