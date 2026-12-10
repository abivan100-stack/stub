import { decodeDescription, encodeDescription } from './sdp'
import { verificationCode } from './code'

export type PairingFailure = 'bad-code' | 'wrong-step' | 'timeout' | 'network' | 'unsupported'

export class PairingError extends Error {
  /** For connection failures: which addresses each side offered, shown on the error screen. */
  detail?: string

  constructor(public kind: PairingFailure) {
    super(kind)
  }
}

/** "192.168.43.12 (udp), 3f2a…local (udp)" from an SDP's host candidates. */
export function candidateList(sdp: string | undefined): string {
  const found = [...(sdp ?? '').matchAll(/^a=candidate:\S+ \d+ (\w+) \d+ (\S+) \d+ typ (\w+)/gm)].map(
    ([, proto, addr]) => `${addr!.endsWith('.local') ? addr!.slice(0, 8) + '…local' : addr} (${proto!.toLowerCase()})`,
  )
  return found.join(', ') || 'none'
}

/** What the rest of the app gets once two devices are linked. A native transport can return the same shape. */
export interface Link {
  channel: RTCDataChannel
  /** 6 digits, identical on both devices. */
  code: string
  close(): void
}

const CONNECT_TIMEOUT_MS = 20_000
const GATHER_TIMEOUT_MS = 4_000

function newConnection(): RTCPeerConnection {
  if (typeof RTCPeerConnection === 'undefined') throw new PairingError('unsupported')
  // No STUN/TURN: the two devices only ever talk across the local link.
  return new RTCPeerConnection({ iceServers: [] })
}

function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      pc.removeEventListener('icegatheringstatechange', check)
      resolve()
    }
    const check = () => pc.iceGatheringState === 'complete' && done()
    // Some browsers never report "complete" on a dead interface; host candidates are in by then anyway.
    const timer = setTimeout(done, GATHER_TIMEOUT_MS)
    pc.addEventListener('icegatheringstatechange', check)
  })
}

/**
 * `abort()` tears the attempt down at once (timer cleared, connection closed). Callers use it when
 * setup fails before the link is handed out, so a retry never sees a half-alive attempt.
 */
function opened(pc: RTCPeerConnection, channel: Promise<RTCDataChannel>): { link: Promise<Link>; abort(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  const link = new Promise<Link>((resolve, reject) => {
    const fail = (e: PairingError) => {
      e.detail = [
        `This device: ${candidateList(pc.localDescription?.sdp)}`,
        `Other device: ${candidateList(pc.remoteDescription?.sdp)}`,
        `Connection state: ${pc.iceConnectionState}`,
      ].join('\n')
      clearTimeout(timer)
      pc.close()
      reject(e)
    }
    timer = setTimeout(() => fail(new PairingError('timeout')), CONNECT_TIMEOUT_MS)
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed') fail(new PairingError('network'))
    })
    channel.then((ch) => {
      const ready = async () => {
        clearTimeout(timer)
        const code = await verificationCode(pc.localDescription!.sdp, pc.remoteDescription!.sdp)
        resolve({ channel: ch, code, close: () => pc.close() })
      }
      if (ch.readyState === 'open') ready()
      else ch.addEventListener('open', ready, { once: true })
    })
  })
  // Closing pc ends the connection, so its state listener never fires again. Only the timer needs clearing.
  return {
    link,
    abort() {
      clearTimeout(timer)
      pc.close()
    },
  }
}

async function decode(payload: string, want: RTCSdpType): Promise<RTCSessionDescriptionInit> {
  let desc: RTCSessionDescriptionInit
  try {
    desc = await decodeDescription(payload)
  } catch {
    throw new PairingError('bad-code')
  }
  if (desc.type !== want) throw new PairingError('wrong-step')
  return desc
}

/**
 * Chromium and Safari hide local IPs behind random ".local" names until the page has camera
 * permission. Those names need mDNS, which phone hotspots often drop. Asking for the camera
 * first (we need it to scan the reply anyway) puts real LAN addresses in the offer.
 */
export async function unlockLocalAddresses(): Promise<void> {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: true })
    s.getTracks().forEach((t) => t.stop())
  } catch {
    // Denied or no camera: carry on with .local names and the text fallback.
  }
}

export interface Offer {
  /** Show this to the other device. */
  payload: string
  /** Feed in the other device's answer; resolves once the channel is open. */
  complete(answer: string): Promise<Link>
  cancel(): void
}

/** The device that taps Send makes the offer. */
export async function createOffer(): Promise<Offer> {
  const pc = newConnection()
  const channel = pc.createDataChannel('stub', { ordered: true })
  channel.binaryType = 'arraybuffer'
  await pc.setLocalDescription(await pc.createOffer())
  await gathered(pc)
  let attempt: ReturnType<typeof opened> | undefined
  return {
    payload: await encodeDescription(pc.localDescription!),
    async complete(answer) {
      const desc = await decode(answer, 'answer')
      attempt = opened(pc, Promise.resolve(channel))
      try {
        await pc.setRemoteDescription(desc)
      } catch (e) {
        attempt.abort()
        throw e
      }
      return attempt.link
    },
    // Stops the connect timer too, so a cancelled attempt can't report a timeout later.
    cancel: () => (attempt ? attempt.abort() : pc.close()),
  }
}

export interface Answer {
  /** Show this back to the device that made the offer. */
  payload: string
  /** Resolves once the other device has scanned the answer and the channel opens. */
  link: Promise<Link>
  cancel(): void
}

/** The device that taps Receive scans the offer and answers it. */
export async function acceptOffer(offer: string): Promise<Answer> {
  const desc = await decode(offer, 'offer')
  const pc = newConnection()
  const channel = new Promise<RTCDataChannel>((resolve) => {
    pc.addEventListener('datachannel', (e) => {
      e.channel.binaryType = 'arraybuffer'
      resolve(e.channel)
    })
  })
  const attempt = opened(pc, channel)
  attempt.link.catch(() => {}) // the caller sees the rejection through `link`
  try {
    await pc.setRemoteDescription(desc)
    await pc.setLocalDescription(await pc.createAnswer())
    await gathered(pc)
    const payload = await encodeDescription(pc.localDescription!)
    return { payload, link: attempt.link, cancel: attempt.abort }
  } catch (e) {
    attempt.abort()
    throw e
  }
}
