// Short codes ("7KQ-2MX"): the two devices swap their pairing codes through /api/pair on the Stub
// website instead of scanning. Needs internet at pairing time; QR scanning stays as the offline path.
// Always the deployed site, so the Android app and pages served by a phone reach it too.

const API: string = import.meta.env.VITE_PAIR_API ?? 'https://stub-black.vercel.app/api/pair'
// Crockford base32, as in directcode.ts. 6 characters never decode as a phone's direct code (7+).
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const POLL_MS = 1500 // then SLOW_POLL_MS after the first minute, to go easy on the store
const SLOW_POLL_MS = 4000
const WAIT_MS = 10 * 60_000
// A network with no internet (a phone hotspot) can hang a request for minutes instead of failing.
const REQUEST_MS = 8000
const deadline = (signal?: AbortSignal) =>
  signal && AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(REQUEST_MS)]) : (signal ?? AbortSignal.timeout(REQUEST_MS))

export function newShortCode(): string {
  return [...crypto.getRandomValues(new Uint8Array(6))].map((b) => ALPHABET[b & 31]).join('')
}

/** "7kq 2mx" -> "7KQ2MX"; null if it isn't a short code. */
export function parseShortCode(text: string): string | null {
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0')
  return clean.length === 6 && [...clean].every((c) => ALPHABET.includes(c)) ? clean : null
}

export const formatShortCode = (code: string) => `${code.slice(0, 3)}-${code.slice(3)}`

async function put(key: string, payload: string): Promise<boolean> {
  // text/plain POST is a "simple" request: no CORS preflight.
  const res = await fetch(`${API}?k=${key}`, {
    method: 'POST',
    body: payload,
    headers: { 'content-type': 'text/plain' },
    signal: deadline(),
  })
  if (res.status === 409) return false
  if (!res.ok) throw new Error(`Couldn't share the code (${res.status})`)
  return true
}

/** null when it isn't there (yet); throws when offline. */
async function take(key: string, signal?: AbortSignal): Promise<string | null> {
  const res = await fetch(`${API}?k=${key}`, { signal: deadline(signal), cache: 'no-store' })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Couldn't read the code (${res.status})`)
  return res.text()
}

/** Puts the sender's offer under a fresh short code. null when offline or the service is down. */
export async function publishOffer(payload: string): Promise<string | null> {
  try {
    for (let i = 0; i < 3; i++) {
      const code = newShortCode()
      if (await put(`${code}.o`, payload)) return code
    }
  } catch {
    // Offline: the QR code still works.
  }
  return null
}

/** Resolves with the receiver's answer; rejects when aborted or after 10 minutes. Network blips are retried. */
export function waitForAnswer(code: string, signal: AbortSignal): Promise<string> {
  const start = Date.now()
  return new Promise((resolve, reject) => {
    const tick = async () => {
      if (signal.aborted) return reject(signal.reason)
      if (Date.now() - start > WAIT_MS) return reject(new Error('expired'))
      const answer = await take(`${code}.a`, signal).catch(() => null)
      if (answer) return resolve(answer)
      setTimeout(tick, Date.now() - start < 60_000 ? POLL_MS : SLOW_POLL_MS)
    }
    tick()
  })
}

/** The sender's offer for a typed code: null if there's no such code (wrong, used or expired). */
export const fetchOffer = (code: string) => take(`${code}.o`)

export async function publishAnswer(code: string, payload: string): Promise<void> {
  if (!(await put(`${code}.a`, payload))) throw new Error('Someone else already answered that code. Start again on both devices.')
}
