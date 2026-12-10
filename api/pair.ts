// Short-code meeting point: two browsers swap their pairing codes here, so neither has to scan.
// Only the ~100-character WebRTC description passes through. Files still go device to device.
//
//   POST /api/pair?k=7KQ2MX.o  body = pairing code  -> 201, or 409 if that key is taken
//   GET  /api/pair?k=7KQ2MX.o                       -> 200 code, or 404 (none, or over 10 minutes old)
//
// ".o" holds the sender's offer and ".a" the receiver's answer. Nothing is deleted on read, so a
// lost response or a receiver that backs out can just try again. Only the first answer is kept
// (no overwrite), and the 6-digit Match check catches anyone who guessed a code and answered first.
//
// Storage: the project's private Vercel Blob store, called over its REST API (the same calls
// @vercel/blob makes) so this repo doesn't pull in a 940 KB SDK for three requests.

// Node's process.env, without pulling Node's types into the browser build's tsconfig.
declare const process: { env: Record<string, string | undefined> }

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
  const text = await res.text()
  if (res.status === 409 || /already exists/i.test(text)) return 409 // someone holds this code
  console.error('[pair] blob put', res.status, text.slice(0, 200)) // e.g. a bad or expired token
  return 502
}

async function read(path: string): Promise<string | null> {
  const { auth, storeId } = blob()
  const url = `https://${storeId}.private.blob.vercel-storage.com/${path}`
  const res = await fetch(`${url}?cache=0`, { headers: auth })
  if (res.status === 404) return null
  if (!res.ok) {
    console.error('[pair] blob get', res.status)
    throw new Error(`blob ${res.status}`)
  }
  const body = await res.text()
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
        const body = await read(path)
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
