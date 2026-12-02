import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { acceptOffer, createOffer } from '../src/pairing/session'
import { encodeDescription } from '../src/pairing/sdp'

const OFFER_SDP = [
  'v=0',
  'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 0.0.0.0',
  'a=candidate:1467250027 1 udp 2122260223 192.168.43.12 53201 typ host generation 0',
  'a=ice-ufrag:x7Yl',
  'a=ice-pwd:Wq9dN1n2g4s8b0C6f2JpQ3vR',
  'a=ice-options:trickle',
  'a=fingerprint:sha-256 5B:9C:0A:18:2D:E1:7F:44:93:C2:66:0F:1A:B7:3E:58:21:D4:9A:6C:F0:13:8E:5D:A7:42:B9:0C:61:E3:7D:28',
  'a=setup:actpass',
  'a=mid:0',
  'a=sctp-port:5000',
  '',
].join('\r\n')
const ANSWER_SDP = OFFER_SDP.replace('actpass', 'active')

class FakeChannel {
  readyState = 'connecting'
  binaryType = ''
  addEventListener() {}
}

/** Just enough RTCPeerConnection for session.ts. Every instance is recorded in `instances`. */
class FakePC {
  static instances: FakePC[] = []
  /** The next instance built rejects setRemoteDescription. */
  static failNext = false

  iceGatheringState = 'complete'
  connectionState = 'new'
  iceConnectionState = 'new'
  localDescription: RTCSessionDescriptionInit | null = null
  remoteDescription: RTCSessionDescriptionInit | null = null
  closed = false
  channel = new FakeChannel()
  private listeners = new Map<string, Array<(e: unknown) => void>>()
  private failRemote: boolean

  constructor() {
    this.failRemote = FakePC.failNext
    FakePC.failNext = false
    FakePC.instances.push(this)
  }

  addEventListener(type: string, fn: (e: unknown) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn])
  }
  removeEventListener() {}
  emit(type: string, event: unknown) {
    for (const fn of this.listeners.get(type) ?? []) fn(event)
  }
  createDataChannel() {
    return this.channel
  }
  async createOffer() {
    return { type: 'offer' as const, sdp: OFFER_SDP }
  }
  async createAnswer() {
    return { type: 'answer' as const, sdp: ANSWER_SDP }
  }
  async setLocalDescription(d: RTCSessionDescriptionInit) {
    this.localDescription = d
  }
  async setRemoteDescription(d: RTCSessionDescriptionInit) {
    if (this.failRemote) throw new Error('setRemoteDescription failed')
    this.remoteDescription = d
  }
  close() {
    this.closed = true
    this.connectionState = 'closed'
  }
}

beforeEach(() => {
  FakePC.instances = []
  FakePC.failNext = false
  vi.stubGlobal('RTCPeerConnection', FakePC)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('failed pairing attempts', () => {
  it('acceptOffer closes the connection and clears its timer when setup fails', async () => {
    const offer = await encodeDescription({ type: 'offer', sdp: OFFER_SDP })
    FakePC.failNext = true
    await expect(acceptOffer(offer)).rejects.toThrow('setRemoteDescription failed')
    expect(FakePC.instances[0]!.closed).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('complete closes the connection and clears its timer when setRemoteDescription fails', async () => {
    FakePC.failNext = true
    const offer = await createOffer()
    const answer = await encodeDescription({ type: 'answer', sdp: ANSWER_SDP })
    await expect(offer.complete(answer)).rejects.toThrow('setRemoteDescription failed')
    expect(FakePC.instances[0]!.closed).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a retry after a failed attempt links up and resolves the link', async () => {
    const offer = await encodeDescription({ type: 'offer', sdp: OFFER_SDP })
    FakePC.failNext = true
    await expect(acceptOffer(offer)).rejects.toThrow()

    const retry = await acceptOffer(offer)
    const pc = FakePC.instances[1]!
    expect(pc.closed).toBe(false)
    expect(retry.payload).toMatch(/^[A-Za-z0-9_-]+$/)

    pc.channel.readyState = 'open'
    pc.emit('datachannel', { channel: pc.channel })
    const link = await retry.link
    expect(link.channel).toBe(pc.channel)
    expect(link.code).toMatch(/^\d{6}$/)
    expect(vi.getTimerCount()).toBe(0)
  })
})
