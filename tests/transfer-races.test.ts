import { expect, it } from 'vitest'
import { Peer } from '../src/transfer/peer'
import { memorySink } from '../src/transfer/sink'

// Messages that cross on the wire (#23, #24, #25). `hook` sees each frame as it's sent.
class FakeChannel extends EventTarget {
  readyState = 'open'
  bufferedAmount = 0
  bufferedAmountLowThreshold = 0
  other!: FakeChannel
  hook?: (d: string | ArrayBuffer) => void
  send(data: string | ArrayBuffer) {
    this.hook?.(data)
    setTimeout(() => this.other.dispatchEvent(new MessageEvent('message', { data })))
  }
  close() {}
}

function pair() {
  const a = new FakeChannel()
  const b = new FakeChannel()
  a.other = b
  b.other = a
  return { a, b, alice: new Peer(a as unknown as RTCDataChannel), bob: new Peer(b as unknown as RTCDataChannel) }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const file = (n: number, name: string) => new File([new Uint8Array(n)], name)
const states = (p: Peer) => p.tickets.map((t) => t.status)

it('a cancel that crosses the start of that file ends cancelled on both sides (#23)', async () => {
  const { a, alice, bob } = pair()
  a.hook = (d) => {
    if (typeof d === 'string' && d.includes('"t":"file"') && d.includes('-02')) bob.cancel(bob.tickets[1]!)
  }
  alice.send([file(100_000, 'a'), file(300_000, 'b'), file(100_000, 'c')])
  await wait(20)
  bob.accept(bob.pending()[0]!.id, memorySink())
  await wait(500)
  expect(states(alice)).toEqual(['done', 'cancelled', 'done'])
  expect(states(bob)).toEqual(['done', 'cancelled', 'done'])
})

it('a file the sender can no longer read fails there and stops the receiver (#24)', async () => {
  const { alice, bob } = pair()
  let n = 0
  const bad = {
    name: 'x',
    size: 200_000,
    type: '',
    slice: (s: number, e: number) => ({
      arrayBuffer: () => (n++ ? Promise.reject(new Error('NotReadableError')) : Promise.resolve(new ArrayBuffer(e - s))),
    }),
  } as unknown as File
  alice.send([bad, file(1000, 'ok')])
  await wait(20)
  bob.accept(bob.pending()[0]!.id, memorySink())
  await wait(500)
  expect(states(alice)).toEqual(['failed', 'done'])
  expect(alice.tickets[0]!.error).toMatch(/Couldn’t read this file/)
  expect(states(bob)).toEqual(['cancelled', 'done'])
})

it('cancelling during Checking after they verified ends Done, not Cancelled (#25)', async () => {
  const { b, alice, bob } = pair()
  b.hook = (d) => {
    if (typeof d === 'string' && d.includes('"t":"ok"')) alice.cancel(alice.tickets[0]!)
  }
  alice.send([file(100_000, 'a')])
  await wait(20)
  bob.accept(bob.pending()[0]!.id, memorySink())
  await wait(300)
  expect(states(alice)).toEqual(['done'])
  expect(states(bob)).toEqual(['done'])
})

it('a small file cancelled as it starts stays cancelled, even if it finishes before the cancel lands', async () => {
  const { a, alice, bob } = pair()
  a.hook = (d) => {
    if (typeof d === 'string' && d.includes('"t":"file"') && d.includes('-02')) bob.cancel(bob.tickets[1]!)
  }
  alice.send([file(100_000, 'a'), file(10, 'tiny')])
  await wait(20)
  bob.accept(bob.pending()[0]!.id, memorySink())
  await wait(300)
  expect(states(alice)).toEqual(['done', 'cancelled'])
  expect(states(bob)).toEqual(['done', 'cancelled'])
  // Their own retry still works.
  a.hook = undefined
  bob.retry(bob.tickets[1]!)
  await wait(300)
  expect(states(alice)).toEqual(['done', 'done'])
  expect(states(bob)).toEqual(['done', 'done'])
})
