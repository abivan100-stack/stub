import { afterEach, describe, expect, it, vi } from 'vitest'

// Stand-in for the Android plugins: records what the sink sends across the bridge,
// and holds the files StubShare hands over.
const calls: { method: string; data?: string }[] = []
const sharedList: { uri: string; name: string; type: string; size: number }[] = []
let failWrite = false
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, convertFileSrc: (uri: string) => `http://localhost/_capacitor_file_${uri}` },
  registerPlugin: () => ({
    open: async () => (calls.push({ method: 'open' }), { id: 'f1' }),
    write: async ({ data }: { data: string }) => {
      if (failWrite) throw new Error('disk full')
      calls.push({ method: 'write', data })
    },
    close: async () => (calls.push({ method: 'close' }), { uri: 'content://x', savedTo: 'Download/Stub/a.bin' }),
    abort: async () => void calls.push({ method: 'abort' }),
    take: async () => ({ files: sharedList.splice(0) }),
  }),
}))

const { nativeSink, takeShared } = await import('../src/transfer/native')

describe('native sink', () => {
  it('batches chunks into ~1 MB writes and delivers every byte in order', async () => {
    calls.length = 0
    const src = Uint8Array.from({ length: 2.5 * 1024 * 1024 }, (_, i) => (i * 13 + (i >> 11)) & 0xff)
    const sink = await nativeSink()({ name: 'a.bin', type: '', size: src.length })
    for (let i = 0; i < src.length; i += 65536) await sink.write(src.subarray(i, i + 65536))
    expect(await sink.close()).toEqual({ uri: 'content://x', savedTo: 'Download/Stub/a.bin' })

    const writes = calls.filter((c) => c.method === 'write')
    expect(writes).toHaveLength(3) // 1 MB, 1 MB, then the last 0.5 MB on close
    const got = Uint8Array.from(writes.map((w) => atob(w.data!)).join(''), (c) => c.charCodeAt(0))
    expect(got.length).toBe(src.length)
    expect(got.every((v, i) => v === src[i])).toBe(true)
    expect(calls.at(-1)!.method).toBe('close')
  })

  it('drops buffered bytes on abort', async () => {
    calls.length = 0
    const sink = await nativeSink()({ name: 'b', type: '', size: 10 })
    await sink.write(new Uint8Array(10))
    await sink.abort()
    expect(calls.map((c) => c.method)).toEqual(['open', 'abort'])
  })

  it('can still abort after the final flush fails in close', async () => {
    calls.length = 0
    const sink = await nativeSink()({ name: 'c', type: '', size: 10 })
    await sink.write(new Uint8Array(10))
    failWrite = true
    await expect(sink.close()).rejects.toThrow('disk full')
    failWrite = false
    await sink.abort()
    expect(calls.map((c) => c.method)).toEqual(['open', 'abort'])
  })
})

describe('takeShared', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    sharedList.length = 0
  })

  const entry = (name: string) => ({ uri: `content://media/${name}`, name, type: 'application/octet-stream', size: 1 })

  it('keeps readable files once and names the unreadable ones', async () => {
    sharedList.push(entry('a.pdf'), entry('b.jpg'), entry('c.txt'))
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('b.jpg')) throw new TypeError('Failed to fetch')
      return new Response(`data for ${url}`)
    })

    const { files, failed } = await takeShared()
    expect(files.map((f) => f.name)).toEqual(['a.pdf', 'c.txt'])
    expect(failed).toEqual(['b.jpg'])
    expect(await files[0]!.text()).toContain('a.pdf')
  })

  it('counts an HTTP error response as a failed file, not as its contents', async () => {
    sharedList.push(entry('a.pdf'), entry('gone.jpg'))
    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('gone.jpg') ? new Response('Not found', { status: 404 }) : new Response(`data for ${url}`),
    )

    const { files, failed } = await takeShared()
    expect(files.map((f) => f.name)).toEqual(['a.pdf'])
    expect(failed).toEqual(['gone.jpg'])
  })

  it('returns no files and every name when nothing can be read', async () => {
    sharedList.push(entry('a.pdf'), entry('b.jpg'))
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })

    expect(await takeShared()).toEqual({ files: [], failed: ['a.pdf', 'b.jpg'] })
  })
})
