<script lang="ts">
  import {
    createOffer,
    formatShortCode,
    nfcStatus,
    publishOffer,
    waitForAnswer,
    shareByNfc,
    unlockLocalAddresses,
    wifiCapabilities,
    type Link,
    type Offer,
  } from '../pairing'
  import { detailOf, failureOf, inlineProblem, type ProblemKind } from './problems'
  import Bar from './Bar.svelte'
  import QrCode from './QrCode.svelte'
  import Scanner from './Scanner.svelte'

  let {
    onlink,
    onfail,
    onback,
    onhotspot,
  }: {
    onlink: (l: Link) => void
    onfail: (k: ProblemKind, detail?: string) => void
    onback: () => void
    /** Android app: pair through this phone's own network instead (see HostFlow). */
    onhotspot?: () => void
  } = $props()

  let stage = $state<'offer' | 'scan'>('offer')
  let canHotspot = $state(false)
  let nfcOn = $state(false)
  let offer = $state<Offer | null>(null)
  let connecting = $state(false)
  let problem = $state<string | null>(null)
  let attempt = $state(0)
  let short = $state<string | null>(null)
  let linked = false
  let live = true
  const stopWaiting = new AbortController()

  $effect(() => {
    wifiCapabilities().then((c) => (canHotspot = c.hotspot))
    nfcStatus().then((s) => (nfcOn = s.share && s.enabled))
    unlockLocalAddresses()
      .then(createOffer)
      .then((o) => (live ? (offer = o) : o.cancel()))
      .catch((e) => onfail(failureOf(e) as ProblemKind, detailOf(e)))
    return () => {
      live = false
      stopWaiting.abort()
      if (!linked) offer?.cancel()
    }
  })

  // Short code: the other device types it, and its reply comes back through the website. Offline, it just doesn't show.
  $effect(() => {
    if (!offer) return
    const payload = offer.payload
    publishOffer(payload).then((code) => {
      if (!code || !live) return
      short = code
      waitForAnswer(code, stopWaiting.signal).then(
        (answer) => {
          if (connecting) return
          stage = 'scan' // shows "Connecting"
          answered(answer, true)
        },
        () => live && (short = null), // expired
      )
    })
  })

  // Tap-to-pair: while the code is on screen, a phone that taps this one gets it.
  $effect(() => {
    if (!nfcOn || stage === 'scan' || !offer) return
    shareByNfc([offer.payload])
    return () => shareByNfc([])
  })

  async function answered(text: string, viaCode = false) {
    connecting = true
    problem = null
    try {
      const link = await offer!.complete(text)
      linked = true
      onlink(link)
    } catch (e) {
      if (!live) return // they left this screen; the attempt was cancelled
      const kind = failureOf(e)
      // A reply that came through the website has no QR to rescan, so any failure ends the attempt.
      problem = viaCode ? null : inlineProblem(kind, 'answer')
      if (!problem) return onfail(kind === 'bad-code' || kind === 'wrong-step' ? 'network' : kind, detailOf(e))
      connecting = false
      attempt++
    }
  }
</script>

<Bar onback={stage === 'scan' && !connecting ? () => (stage = 'offer') : onback} step={[stage === 'offer' ? 1 : 2, 2]} />

<main class="pair">
  {#if stage === 'offer'}
    <div class="copy">
      <h1>Let them scan this</h1>
      <p class="quiet">On the other device, open Stub and tap Receive.</p>
    </div>
    {#if short}
      <div class="short slip">
        <span class="quiet">Or type this code on the other device</span>
        <strong class="mono" aria-label="Code {short.split('').join(' ')}">{formatShortCode(short)}</strong>
      </div>
    {/if}
    <div class="slip panel">
      {#if offer}
        <QrCode payload={offer.payload} label="Pairing code for the other device to scan" />
      {:else}
        <p class="wait mono" role="status">Making your code</p>
      {/if}
    </div>
    {#if nfcOn}<p class="nfc quiet">Or hold the phones back to back.</p>{/if}
    {#if canHotspot && onhotspot}
      <div class="alt">
        <button class="link" onclick={onhotspot}>Not on the same Wi-Fi, or using a hotspot? Connect through this phone</button>
      </div>
    {/if}
    <button class="btn go wide next" disabled={!offer} onclick={() => (stage = 'scan')}>They scanned it. Next</button>
  {:else}
    <div class="copy">
      <h1>Now scan their reply</h1>
      <p class="quiet">Point at the other screen.</p>
    </div>
    <div class="slip panel">
      {#if connecting}
        <p class="wait mono" role="status">Connecting</p>
      {:else}
        {#key attempt}<Scanner onresult={answered} label="Camera view for scanning their reply" />{/key}
      {/if}
      {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
    </div>
  {/if}
</main>

<style>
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
  .wait::after {
    content: '';
    width: 120px;
    height: 6px;
    margin-top: calc(var(--s7) * -1);
    border: var(--line) solid var(--rule);
    background: linear-gradient(var(--signal), var(--signal)) 0 0 / 30% 100% no-repeat;
    animation: shuttle 1.2s steps(8) infinite alternate;
  }
  @keyframes shuttle {
    to {
      background-position: 100% 0;
    }
  }
  .problem {
    margin-top: var(--s4);
    padding: var(--s3);
    border-left: 4px solid var(--danger);
    font-size: var(--t-sm);
  }
  .nfc {
    font-size: var(--t-sm);
    text-align: center;
    max-width: none; /* the global 60ch cap would push it off centre */
  }
  .short {
    display: grid;
    gap: var(--s2);
    justify-items: center;
    padding: var(--s4);
    text-align: center;
  }
  .short span {
    font-size: var(--t-sm);
    max-width: none;
  }
  .short strong {
    font-size: var(--t-xl);
    letter-spacing: 0.12em;
  }
  .next {
    position: sticky;
    bottom: var(--s4);
  }
</style>
