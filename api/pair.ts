// Short-code meeting point: two browsers swap their pairing codes here, so neither has to scan.
// Only the ~100-character WebRTC description passes through. Files still go device to device.
//
//   POST /api/pair?k=7KQ2MX.o  body = pairing code  -> 201, or 409 if that key is taken
//   GET  /api/pair?k=7KQ2MX.o                       -> 200 code (deleted once read), or 404
//
// ".o" holds the sender's offer and ".a" the receiver's answer. The 6-digit Match check on both
// screens still catches anyone who guessed a code and answered first.
//
// Storage: the project's private Vercel Blob store, called over its REST API (the same calls
// @vercel/blob makes) so this repo doesn't pull in a 940 KB SDK for three requests.

const KEY = /^[0-9A-HJKMNP-TV-Z]{6}\.[oa]$/
const PAYLOAD = /^[A-Za-z0-9_-]{20,1000}$/
const MAX_AGE_MS = 10 * 60_000
const API = 'https://vercel.com/api/blob'

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'cache-control': 'no-store',
}
const reply = (status: number, body = '') => new Response(body, { status, headers: { ...cors, 'content-type': 'text/plain' } })

function blob() {
  const token = process.env.BLOB_READ_WRITE_TOKEN ?? ''
  const storeId = token.split('_')[3] ?? ''
  return { token, storeId, auth: { authorization: `Bearer ${token}`, 'x-api-version': '13', 'x-vercel-blob-store-id': storeId } }
}

async function write(path: string, body: string): Promise<number> {
  const { auth } = blob()
  const res = await fetch(`${API}/?${new URLSearchParams({ pathname: path })}`, {
    method: 'PUT',
    body,
    headers: {
      ...auth,
      'x-vercel-blob-access': 'private',
      'x-add-random-suffix': '0',
      'x-allow-overwrite': '0',
      'x-content-type': 'text/plain',
      'x-ttl-days': '1', // leftovers are swept the next day; reads also ignore anything over 10 minutes old
    },
  })
  if (res.ok) return 201
  // A 4xx here means the store refused to overwrite: someone already holds this code.
  return res.status < 500 ? 409 : 502
}

async function take(path: string): Promise<string | null> {
  const { auth, storeId } = blob()
  const url = `https://${storeId}.private.blob.vercel-storage.com/${path}`
  const res = await fetch(`${url}?cache=0`, { headers: auth })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`blob ${res.status}`)
  const body = await res.text()
  // One reader per code. A failed delete only leaves it for the age check and the 1-day sweep.
  await fetch(`${API}/delete`, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ urls: [url] }),
  }).catch(() => {})
  const modified = Date.parse(res.headers.get('last-modified') ?? '')
  return Date.now() - modified > MAX_AGE_MS ? null : body
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') return reply(204)
    const key = new URL(request.url).searchParams.get('k') ?? ''
    if (!KEY.test(key)) return reply(400, 'bad key')
    const path = `pair/${key}`
    try {
      if (request.method === 'GET') {
        const body = await take(path)
        return body === null ? reply(404) : reply(200, body)
      }
      if (request.method === 'POST') {
        const body = (await request.text()).trim()
        if (!PAYLOAD.test(body)) return reply(400, 'bad code')
        return reply(await write(path, body))
      }
      return reply(405)
    } catch {
      return reply(502)
    }
  },
}
