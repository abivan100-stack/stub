import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '../api/pair'

// A stand-in for the Vercel Blob REST API: PUT refuses to overwrite, GET returns body + last-modified.
const store = new Map<string, { body: string; at: number }>()
const blobFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input))
  if (init?.method === 'PUT') {
    const path = url.searchParams.get('pathname')!
    if (store.has(path)) return new Response('{"error":{"message":"This blob already exists"}}', { status: 400 })
    store.set(path, { body: String(init.body), at: Date.now() })
    return Response.json({ url: 'x' })
  }
  const hit = store.get(url.pathname.slice(1))
  return hit ? new Response(hit.body, { headers: { 'last-modified': new Date(hit.at).toUTCString() } }) : new Response('', { status: 404 })
})

beforeEach(() => {
  store.clear()
  vi.stubGlobal('fetch', blobFetch)
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'vercel_blob_rw_store123_secret')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const call = (method: string, k: string, body?: string) =>
  api.fetch(new Request(`https://stub.test/api/pair?k=${k}`, { method, body }))
const code = 'oABCDEFGHIJKLMNOPQRSTUVWXYZ_-0123'

it('stores a code once, reads it back as often as asked, and refuses a second writer', async () => {
  expect((await call('GET', '7KQ2MX.o')).status).toBe(404)
  expect((await call('POST', '7KQ2MX.o', code)).status).toBe(201)
  expect((await call('POST', '7KQ2MX.o', code)).status).toBe(409)
  for (let i = 0; i < 2; i++) expect(await (await call('GET', '7KQ2MX.o')).text()).toBe(code)
  expect((await call('GET', '7KQ2MX.o')).headers.get('access-control-allow-origin')).toBe('*')
})

it('rejects odd keys and bodies, so nothing outside pair/<code>.<o|a> can be touched', async () => {
  for (const k of ['7KQ2MX', '7KQ2MX.x', '../x.o', '7KQ2M.o', '7KQ2MU.o']) expect((await call('GET', k)).status).toBe(400)
  expect((await call('POST', '7KQ2MX.a', 'WIFI:S:x;;')).status).toBe(400)
  expect((await call('POST', '7KQ2MX.a', 'https://evil.test/')).status).toBe(400)
})

it('treats a code over 10 minutes old as gone', async () => {
  await call('POST', '7KQ2MX.o', code)
  store.get('pair/7KQ2MX.o')!.at -= 11 * 60_000
  expect((await call('GET', '7KQ2MX.o')).status).toBe(404)
})

it('reports a broken store as 502, not as a taken code', async () => {
  blobFetch.mockResolvedValueOnce(new Response('{"error":{"code":"forbidden"}}', { status: 403 }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  expect((await call('POST', '7KQ2MX.o', code)).status).toBe(502)
})
