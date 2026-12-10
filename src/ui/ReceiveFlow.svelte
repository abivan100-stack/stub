<script lang="ts">
  import { untrack } from 'svelte'
  import {
    acceptOffer,
    fetchOffer,
    joinWifi,
    parseShortCode,
    publishAnswer,
    nfcStatus,
    pairThroughPhone,
    parseConnectUrl,
    parseWifiQr,
    readByNfc,
    unlockLocalAddresses,
    stopWifi,
    wifiCapabilities,
    type Answer,
    type Link,
    type WifiCredentials,
  } from '../pairing'
  import { isNative } from '../transfer'
  import { detailOf, failureOf, inlineProblem, type ProblemKind } from './problems'
  import Bar from './Bar.svelte'
  import QrCode from './QrCode.svelte'
  import Scanner from './Scanner.svelte'

  let {
    onlink,
    onfail,
    onback,
    code: startCode,
  }: {
    onlink: (l: Link) => void
    onfail: (k: ProblemKind, detail?: string) => void
    onback: () => void
    /** A short code typed on Home: start with it instead of the camera. */
    code?: string
  } = $props()

  let answer = $state<Answer | null>(null)
  let reading = $state<string | null>(null)
  let problem = $state<string | null>(null)
  let attempt = $state(0)
  // The sender made a hotspot: we joined it (Android app), or the user has to join it by hand (web).
  let joined = $state<string | null>(null)
  let joinByHand = $state<WifiCredentials | null>(null)
  let nfcOn = $state(false)
  let linked = false
  let gone = false
  let typed = $state('')
  // The answer went back through the website, so there's no reply QR to show.
  let answerSent = $state(false)

  nfcStatus().then((s) => (nfcOn = s.read && s.enabled))

  // Tap-to-pair: the sender's tag holds the Wi-Fi details (if it made a hotspot), then its code.
  $effect(() => {
    if (!nfcOn || answer) return
    return readByNfc(async (records) => {
      if (reading) return
      for (const r of records) {
        await scanned(r)
        if (answer || problem) break
      }
    })
  })

  $effect(() => () => {
    gone = true
    if (!linked) {
      answer?.cancel()
      stopWifi()
    }
  })

  async function scanned(text: string, short?: string) {
    problem = null
    const wifi = parseWifiQr(text)
    if (wifi) return useWifi(wifi)
    const phone = parseConnectUrl(text)
    if (phone) return connectToPhone(text, phone)
    reading = short ? 'Connecting' : 'Reading code'
    try {
      // With camera permission, the reply carries real LAN addresses instead of ".local" names
      // (matters when the code was pasted rather than scanned).
      await unlockLocalAddresses()
      const a = await acceptOffer(text)
      if (gone) return a.cancel()
      if (short) {
        // If the website can't take the reply, fall back to showing it as a QR code.
        answerSent = await publishAnswer(short, a.payload).then(
          () => true,
          () => false,
        )
        if (gone) return a.cancel()
      }
      answer = a
      a.link.then(
        (l) => {
          linked = true
          onlink(l)
        },
        (e) => !gone && onfail(failureOf(e) as ProblemKind, detailOf(e)),
      )
    } catch (e) {
      const kind = failureOf(e)
      problem = inlineProblem(kind, 'offer')
      if (!problem) return onfail(kind as ProblemKind, detailOf(e))
      attempt++
    } finally {
      reading = null
    }
  }

  async function useShortCode(text: string) {
    const short = parseShortCode(text)
    if (!short) {
      problem = 'Codes are 6 characters, like 7KQ-2MX. Check it on the other screen.'
      return
    }
    problem = null
    reading = 'Getting their code'
    let offer: string | null
    try {
      offer = await fetchOffer(short)
    } catch {
      reading = null
      problem = 'Couldn’t reach the Stub website. Check this device is online, or scan their code instead.'
      return
    }
    reading = null
    if (gone) return
    if (!offer) {
      problem = 'No code like that. Check it, or tap Send again on the other device (each code works once, for 10 minutes).'
      return
    }
    await scanned(offer, short)
  }

  // Only the code it opened with; later prop changes don't restart pairing.
  untrack(() => startCode && useShortCode(startCode))

  /** A phone's connect link: pair through that phone's relay (works on its hotspot, no WebRTC). */
  async function connectToPhone(url: string, phone: { base: string; pin: string }) {
    // The website (https) can't call a phone over http, so open the page the phone serves instead.
    if (location.protocol === 'https:' && !isNative) {
      location.href = url
      return
    }
    reading = 'Connecting to the phone'
    try {
      const l = await pairThroughPhone(phone.pin, phone.base)
      if (gone) return l.close()
      linked = true
      onlink(l)
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e)
      attempt++
    } finally {
      reading = null
    }
  }

  async function useWifi(w: WifiCredentials) {
    if (!(await wifiCapabilities()).join) {
      joinByHand = w
      attempt++
      return
    }
    reading = `Joining ${w.ssid}`
    try {
      await joinWifi(w)
      joined = w.ssid
      joinByHand = null
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e)
      joinByHand = w
    } finally {
      reading = null
      attempt++
    }
  }
</script>

<Bar {onback} step={[answer ? 2 : 1, 2]} />

<main class="pair">
  {#if !answer}
    <div class="copy">
      <h1>Scan their code</h1>
      <p class="quiet">
        {joined ? `Joined ${joined}. Now scan their Stub code.` : 'Point at the screen that tapped Send.'}
        {#if nfcOn}Or hold the phones back to back.{/if}
      </p>
    </div>
    {#if joinByHand}
      <div class="slip byhand" role="status">
        <p>Join this Wi-Fi in this device’s Wi-Fi settings, then scan their Stub code. If it isn’t listed, ask them to tap “Switch to 2.4 GHz” on their phone.</p>
        <dl class="creds mono">
          <dt>Network</dt>
          <dd>{joinByHand.ssid}</dd>
          <dt>Password</dt>
          <dd>{joinByHand.password || 'none'}</dd>
        </dl>
      </div>
    {/if}
    <div class="slip panel">
      {#if reading}
        <p class="wait mono" role="status">{reading}</p>
      {:else}
        {#key attempt}<Scanner onresult={(t) => scanned(t)} label="Camera view for scanning their code" />{/key}
      {/if}
      {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
    </div>
    <form
      class="typed"
      onsubmit={(e) => {
        e.preventDefault()
        if (!reading) useShortCode(typed)
      }}
    >
      <label for="short-code">Or type the code shown under theirs</label>
      <div class="row">
        <input
          id="short-code"
          class="mono"
          bind:value={typed}
          placeholder="7KQ-2MX"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
        />
        <button class="btn small" type="submit" disabled={!typed.trim() || !!reading}>Connect</button>
      </div>
    </form>
  {:else if answerSent}
    <div class="copy">
      <h1>Connecting</h1>
      <p class="quiet" role="status">Waiting for the other device</p>
    </div>
  {:else}
    <div class="copy">
      <h1>Let them scan this</h1>
      <p class="quiet" role="status">Waiting for them to scan</p>
    </div>
    <div class="slip panel">
      <QrCode payload={answer.payload} label="Reply code for the other device to scan" />
    </div>
  {/if}
</main>

<style>
  .typed {
    display: grid;
    gap: var(--s2);
    font-size: var(--t-sm);
  }
  .typed .row {
    display: flex;
    gap: var(--s2);
  }
  .typed input {
    flex: 1;
    min-width: 0;
    min-height: 40px;
    padding: 0 var(--s3);
    border: var(--line) solid var(--rule);
    border-radius: var(--radius);
    background: var(--slip);
    color: var(--ink);
    font-size: var(--t-md);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .byhand {
    display: grid;
    gap: var(--s3);
    padding: var(--s4);
    border-left: 4px solid var(--signal);
    font-size: var(--t-sm);
  }
  .creds {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--s1) var(--s4);
    margin: 0;
  }
  .creds dt {
    color: var(--ink-2);
  }
  .creds dd {
    margin: 0;
    word-break: break-all;
  }
  .pair {
    display: grid;
    gap: var(--s5);
    width: 100%;
    max-width: 30rem;
    margin: 0 auto;
    padding: var(--s6) var(--s4) var(--s7);
  }
  h1 {
    font-size: var(--t-2xl);
  }
  .copy {
    display: grid;
    gap: var(--s3);
  }
  .panel {
    padding: var(--s4);
  }
  .wait {
    display: grid;
    place-items: center;
    aspect-ratio: 1;
    max-width: 340px;
    margin: 0 auto;
    font-size: var(--t-sm);
  }
  .problem {
    margin-top: var(--s4);
    padding: var(--s3);
    border-left: 4px solid var(--danger);
    font-size: var(--t-sm);
  }
</style>
