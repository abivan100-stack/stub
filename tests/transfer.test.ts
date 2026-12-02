import { describe, expect, it, vi } from 'vitest'
import { CHUNK_SIZE, chunkCount, packChunk, readChunks, rootHash, sha256, unpackChunk } from '../src/transfer/chunk'
import { Peer, FINISHED, type Ticket } from '../src/transfer/peer'
import { memorySink, type SinkFactory } from '../src/transfer/sink'

function bytes(n: number, seed = 1): Uint8Array {
  const b = new Uint8Array(n)
  for (let i = 0; i < n; i++) b[i] = (i * 31 + seed) & 0xff
  return b
}

describe('chunking and hashing', () => {
  it('counts chunks', () => {
    expect(chunkCount(0)).toBe(0)
    expect(chunkCount(1)).toBe(1)
    expect(chunkCount(CHUNK_SIZE)).toBe(1)
    expect(chunkCount(CHUNK_SIZE + 1)).toBe(2)
  })

  it('packs and unpacks a chunk', async () => {
    const data = bytes(1000)
    const { frame, hash } = await packChunk(7, data.buffer as ArrayBuffer)
    const out = unpackChunk(frame)
    expect(out.index).toBe(7)
    expect(out.hash).toEqual(hash)
    expect(out.data).toEqual(data)
    expect(await sha256(out.data as BufferSource)).toEqual(hash)
  })

  it('splits a blob and reassembles it byte for byte', async () => {
    const src = bytes(CHUNK_SIZE * 2 + 123)
    const parts: Uint8Array[] = []
    for await (const c of readChunks(new Blob([src as BlobPart]))) parts.push(new Uint8Array(c))
    expect(parts.map((p) => p.length)).toEqual([CHUNK_SIZE, CHUNK_SIZE, 123])
    expect(new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer())).toEqual(src)
  })

  it('root hash depends on order', async () => {
    const a = await sha256(bytes(10, 1) as BufferSource)
    const b = await sha256(bytes(10, 2) as BufferSource)
    expect(await rootHash([a, b])).not.toBe(await rootHash([b, a]))
    expect(await rootHash([a, b])).toMatch(/^[0-9a-f]{64}$/)
  })
})

// Two in-memory channel ends wired together, close enough to RTCDataChannel for Peer.
class FakeChannel extends EventTarget {
  readyState = 'open'
  bufferedAmount = 0
  bufferedAmountLowThreshold = 0
  other!: FakeChannel
  tamper?: (data: ArrayBuffer) => ArrayBuffer
  send(data: string | ArrayBuffer) {
    const payload = typeof data === 'string' ? data : (this.tamper?.(data) ?? data)
    setTimeout(() => this.other.dispatchEvent(new MessageEvent('message', { data: payload })))
  }
  close() {
    for (const c of [this, this.other]) {
      c.readyState = 'closed'
      c.dispatchEvent(new Event('close'))
    }
  }
}

function pair() {
  const a = new FakeChannel()
  const b = new FakeChannel()
  a.other = b
  b.other = a
  return { a, b, alice: new Peer(a as unknown as RTCDataChannel), bob: new Peer(b as unknown as RTCDataChannel) }
}

function settled(peer: Peer, n: number): Promise<Ticket[]> {
  return new Promise((resolve) => {
    const check = () => {
      const done = peer.tickets.filter((t) => FINISHED.includes(t.status))
      if (done.length >= n) resolve(peer.tickets)
    }
    peer.onchange = check
    check()
  })
}

async function offered(peer: Peer) {
  await new Promise<void>((r) => (peer.onchange = () => peer.pending().length && r()))
  return peer.pending()[0]!
}

function until(peer: Peer, ok: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const check = () => ok() && resolve()
    peer.onchange = check
    check()
  })
}

describe('Peer protocol', () => {
  it('sends a queue of files that arrive verified and identical', async () => {
    const { alice, bob } = pair()
    const one = bytes(CHUNK_SIZE * 3 + 17, 3)
    const two = bytes(10, 9)
    alice.send([new File([one as BlobPart], 'one.bin'), new File([two as BlobPart], 'two.txt', { type: 'text/plain' }), new File([], 'empty')])

    const batch = await offered(bob)
    expect(batch.tickets.map((t) => t.name)).toEqual(['one.bin', 'two.txt', 'empty'])
    expect(batch.total).toBe(one.length + two.length)
    bob.accept(batch.id, memorySink())

    const received = await settled(bob, 3)
    expect(received.every((t) => t.status === 'done')).toBe(true)
    expect(new Uint8Array(await received[0]!.blob!.arrayBuffer())).toEqual(one)
    expect(received[1]!.blob!.type).toBe('text/plain')
    expect(received[2]!.blob!.size).toBe(0)
    expect((await settled(alice, 3)).every((t) => t.status === 'done')).toBe(true)
  })

  it('works in the other direction too', async () => {
    const { alice, bob } = pair()
    bob.send([new File(['hi'], 'back.txt')])
    alice.accept((await offered(alice)).id, memorySink())
    expect((await settled(alice, 1))[0]!.status).toBe('done')
  })

  it('marks every file declined when the batch is declined', async () => {
    const { alice, bob } = pair()
    alice.send([new File(['a'], 'a'), new File(['b'], 'b')])
    bob.decline((await offered(bob)).id)
    expect((await settled(alice, 2)).map((t) => t.status)).toEqual(['declined', 'declined'])
  })

  it('fails a damaged chunk, then succeeds on retry', async () => {
    const { a, alice, bob } = pair()
    let damage = true
    a.tamper = (buf) => {
      if (!damage) return buf
      damage = false
      const copy = new Uint8Array(buf.slice(0))
      copy[copy.length - 1]! ^= 0xff
      return copy.buffer
    }
    alice.send([new File([bytes(5000) as BlobPart], 'x')])
    bob.accept((await offered(bob)).id, memorySink())
    const [t] = await settled(bob, 1)
    expect(t!.status).toBe('failed')
    expect((await settled(alice, 1))[0]!.status).toBe('failed')

    bob.retry(t!)
    await new Promise<void>((r) => (bob.onchange = () => t!.status === 'done' && r()))
    expect(new Uint8Array(await t!.blob!.arrayBuffer())).toEqual(bytes(5000))
  })

  it('fails the transfer when a received chunk cannot be saved, then recovers on retry', async () => {
    const { alice, bob } = pair()
    const data = bytes(CHUNK_SIZE * 3 + 17, 5)
    alice.send([new File([data as BlobPart], 'big.bin')])

    // The second write ever attempted rejects once, like a full disk; later writes succeed.
    let writes = 0
    const abort = vi.fn(async () => {})
    const healthy = memorySink()
    const flaky: SinkFactory = async (meta) => {
      const sink = await healthy(meta)
      return {
        ...sink,
        async write(chunk) {
          if (++writes === 2) throw new Error('disk full')
          return sink.write(chunk)
        },
        abort,
      }
    }
    bob.accept((await offered(bob)).id, flaky)

    const [t] = await settled(bob, 1)
    expect(t!.status).toBe('failed')
    expect(t!.error).toBe('Couldn’t save this file. Is the device out of space?')
    expect(abort).toHaveBeenCalledTimes(1)
    const sent = alice.tickets[0]!
    await until(alice, () => FINISHED.includes(sent.status))
    expect(sent.status).toBe('failed')

    bob.retry(t!)
    await until(bob, () => t!.status === 'done')
    await until(alice, () => sent.status === 'done')
    expect(new Uint8Array(await t!.blob!.arrayBuffer())).toEqual(data)
  })

  it('aborts the sink when its final close fails', async () => {
    const { alice, bob } = pair()
    alice.send([new File([bytes(10) as BlobPart], 'x')])
    const aborted = vi.fn()
    const flaky: SinkFactory = async (meta) => {
      const inner = await memorySink()(meta)
      return {
        ...inner,
        close: async () => {
          throw new Error('disk full')
        },
        abort: async () => {
          aborted()
          await inner.abort()
        },
      }
    }
    bob.accept((await offered(bob)).id, flaky)
    const [t] = await settled(bob, 1)
    expect(t!.status).toBe('failed')
    expect(aborted).toHaveBeenCalledOnce()
    expect((await settled(alice, 1))[0]!.status).toBe('failed')
  })

  it('fails open transfers when the link drops', async () => {
    const { a, alice, bob } = pair()
    alice.send([new File([bytes(10) as BlobPart], 'x')])
    await offered(bob)
    a.close()
    const [t] = await settled(alice, 1)
    expect(t!.status).toBe('failed')
    expect(t!.error).toBe('Connection lost')
    expect(alice.connected).toBe(false)
  })

  it('keeps two batches apart when the id generator repeats a value', async () => {
    const { alice, bob } = pair()
    // First two candidate ids collide; the third differs.
    const fill = (v: number[]) => (arr: ArrayBufferView) => {
      new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength).set(v)
      return arr
    }
    const spy = vi.spyOn(crypto, 'getRandomValues')
    spy
      .mockImplementationOnce(fill([0xab, 0xcd]) as never)
      .mockImplementationOnce(fill([0xab, 0xcd]) as never)
      .mockImplementationOnce(fill([0x12, 0x34]) as never)
    try {
      alice.send([new File([bytes(CHUNK_SIZE + 5, 4) as BlobPart], 'a1.bin'), new File(['a2'], 'a2.txt')])
      alice.send([new File([bytes(30, 5) as BlobPart], 'b1.bin')])
    } finally {
      spy.mockRestore()
    }

    await new Promise<void>((r) => (bob.onchange = () => bob.pending().length === 2 && r()))
    const [first, second] = bob.pending()
    expect(first!.id).not.toBe(second!.id)
    bob.accept(first!.id, memorySink())
    bob.accept(second!.id, memorySink())

    const received = await settled(bob, 3)
    const ids = received.map((t) => t.id)
    expect(new Set(ids).size).toBe(3)
    const byName = new Map(received.map((t) => [t.name, t]))
    expect(new Uint8Array(await byName.get('a1.bin')!.blob!.arrayBuffer())).toEqual(bytes(CHUNK_SIZE + 5, 4))
    expect(await byName.get('a2.txt')!.blob!.text()).toBe('a2')
    expect(new Uint8Array(await byName.get('b1.bin')!.blob!.arrayBuffer())).toEqual(bytes(30, 5))
    expect(byName.get('a1.bin')!.batch).toBe(first!.id)
    expect(byName.get('b1.bin')!.batch).toBe(second!.id)

    const sent = await settled(alice, 3)
    expect(new Set(sent.map((t) => t.batch)).size).toBe(2)
    expect(sent.every((t) => t.status === 'done')).toBe(true)
  })

  // Cancel a file before the receiver accepts it, then bring it back.
  async function cancelBeforeAccept(alice: Peer, bob: Peer, data: Uint8Array) {
    alice.send([new File([data as BlobPart], 'x.bin')])
    const first = await offered(bob)
    alice.cancel(alice.tickets[0]!)
    await new Promise<void>((r) => {
      const check = () => bob.tickets[0]?.status === 'cancelled' && r()
      bob.onchange = check
      check()
    })
    return first
  }

  it('re-offers a file cancelled before acceptance, and sends it once accepted', async () => {
    const { alice, bob } = pair()
    const data = bytes(CHUNK_SIZE + 5, 4)
    const first = await cancelBeforeAccept(alice, bob, data)

    alice.retry(alice.tickets[0]!)
    const second = await offered(bob)
    expect(second.id).not.toBe(first.id)
    bob.accept(second.id, memorySink())

    const got = (await settled(bob, 2)).find((t) => t.id === second.tickets[0]!.id)!
    expect(got.status).toBe('done')
    expect(new Uint8Array(await got.blob!.arrayBuffer())).toEqual(data)
    expect((await settled(alice, 1))[0]!.status).toBe('done')
  })

  it('ends as declined when the receiver declines the fresh offer', async () => {
    const { alice, bob } = pair()
    await cancelBeforeAccept(alice, bob, bytes(10))

    alice.retry(alice.tickets[0]!)
    bob.decline((await offered(bob)).id)
    expect((await settled(alice, 1))[0]!.status).toBe('declined')
  })

  it('re-offers when the receiver retries a file cancelled before acceptance', async () => {
    const { alice, bob } = pair()
    const data = bytes(20, 6)
    await cancelBeforeAccept(alice, bob, data)

    bob.retry(bob.tickets[0]!)
    const again = await offered(bob)
    bob.accept(again.id, memorySink())

    const got = (await settled(bob, 2)).find((t) => t.id === again.tickets[0]!.id)!
    expect(got.status).toBe('done')
    expect(new Uint8Array(await got.blob!.arrayBuffer())).toEqual(data)
    expect((await settled(alice, 1))[0]!.status).toBe('done')
  })
})
