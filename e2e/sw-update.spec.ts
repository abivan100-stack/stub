import { expect, test, type Page } from '@playwright/test'
import { appendFile, cp, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, preview, type PreviewServer } from 'vite'

// Two builds of the app: v1 is served first, then v2 (same origin, same port) replaces it while a
// transfer is running. v2 differs only in sw.js (a trailing comment), which is what makes the browser
// treat it as a new service worker, the same as a real deploy that changes the precache manifest.
// The test runs its own preview server on a dedicated port, not the dev server on 5174.

const PORT = 4180
const ORIGIN = `http://127.0.0.1:${PORT}`
const root = fileURLToPath(new URL('..', import.meta.url))
const configFile = join(root, 'vite.config.ts')

let dirs: { v1: string; v2: string }
let server: PreviewServer | undefined

async function serve(outDir: string) {
  server = await preview({
    root,
    configFile,
    mode: 'http', // plain http on localhost, no self-signed cert
    logLevel: 'warn',
    build: { outDir },
    preview: { host: '127.0.0.1', port: PORT, strictPort: true },
  })
}

async function stopServer() {
  await server?.close()
  server = undefined
}

type StubWindow = Window & { stubAlive?: boolean }

async function copyCode(page: Page): Promise<string> {
  await page.getByText(/Can’t scan\? Send the code as text/).click()
  return page.getByTestId('code-out').inputValue()
}

async function pasteCode(page: Page, code: string) {
  await page.getByText(/Can’t scan\? Paste their code/).click()
  await page.getByTestId('code-in').fill(code)
  await page.getByRole('button', { name: 'Use this code' }).click()
}

test.beforeAll(async () => {
  test.setTimeout(240_000)
  const base = await mkdtemp(join(tmpdir(), 'stub-sw-'))
  dirs = { v1: join(base, 'v1'), v2: join(base, 'v2') }
  await build({ root, configFile, mode: 'http', logLevel: 'warn', build: { outDir: dirs.v1, emptyOutDir: true } })
  await cp(dirs.v1, dirs.v2, { recursive: true })
  await appendFile(join(dirs.v2, 'sw.js'), '\n// stub test: build 2\n')
  expect(await readFile(join(dirs.v1, 'sw.js'), 'utf8')).not.toContain('build 2')
})

test.afterEach(stopServer)

test('a new version waits out a live transfer, then takes over on Home', async ({ browser }) => {
  test.setTimeout(180_000)
  await serve(dirs.v1)
  const opts = { permissions: ['camera'] }
  const alice = await (await browser.newContext(opts)).newPage()
  const bob = await (await browser.newContext(opts)).newPage()

  // Alice's page must be controlled by v1 before the update, or the app would not show a refresh prompt.
  await alice.goto(`${ORIGIN}/`)
  await alice.evaluate(() => navigator.serviceWorker.ready)
  await alice.reload()
  await expect.poll(() => alice.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await alice.evaluate(() => Object.assign(window, { stubAlive: true }))

  // Pair the two pages with the text fallback, as transfer.spec.ts does.
  await bob.goto(`${ORIGIN}/`)
  await alice.getByRole('button', { name: /^Send/ }).click()
  const offer = await copyCode(alice)
  await alice.getByRole('button', { name: 'They scanned it. Next' }).click()
  await bob.getByRole('button', { name: /^Receive/ }).click()
  await pasteCode(bob, offer)
  const answer = await copyCode(bob)
  await pasteCode(alice, answer)
  await alice.getByRole('button', { name: 'Match', exact: true }).click({ timeout: 30_000 })
  await bob.getByRole('button', { name: 'Match', exact: true }).click()
  await expect(alice.getByText('Nothing sent yet')).toBeVisible()

  // Start a transfer big enough to be running when the update arrives.
  const data = Buffer.alloc(8_000_000)
  for (let i = 0; i < data.length; i++) data[i] = (i * 7 + (i >> 9)) & 0xff
  await alice.getByTestId('file-input').setInputFiles([{ name: 'survey.bin', mimeType: 'application/octet-stream', buffer: data }])
  await alice.getByRole('button', { name: 'Send', exact: true }).click()
  await bob.getByRole('button', { name: 'Accept' }).click()

  // Deploy v2 mid-transfer and ask Alice's browser to check for a new service worker.
  await stopServer()
  await serve(dirs.v2)
  await alice.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update())
  await expect
    .poll(() => alice.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting), { timeout: 60_000 })
    .toBe(true)

  // The update is waiting, and the page has not reloaded.
  expect(await alice.evaluate(() => (window as StubWindow).stubAlive)).toBe(true)

  await expect(bob.getByRole('heading', { name: 'All done' })).toBeVisible({ timeout: 60_000 })
  await expect(alice.getByRole('heading', { name: 'All done' })).toBeVisible()
  expect(await alice.evaluate(() => (window as StubWindow).stubAlive)).toBe(true)

  const download = bob.waitForEvent('download')
  await bob.getByRole('link', { name: 'Save survey.bin' }).click()
  expect((await readFile(await (await download).path())).equals(data)).toBe(true)

  // Back on Home the waiting version takes over: Alice's page reloads once, and v2 controls it.
  // Wait for the reload itself: evaluating while it is in flight throws "execution context destroyed".
  const reloaded = alice.waitForEvent('load', { timeout: 30_000 })
  await alice.locator('.done').getByRole('button', { name: 'Disconnect' }).click()
  await reloaded
  await expect(alice.getByRole('button', { name: /^Send/ })).toBeVisible()
  expect(await alice.evaluate(() => (window as StubWindow).stubAlive ?? false)).toBe(false)
  await expect
    .poll(() =>
      alice.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration()
        return !!navigator.serviceWorker.controller && !reg?.waiting
      }),
    )
    .toBe(true)

  // Offline reload still loads the app from the precache.
  await alice.context().setOffline(true)
  await alice.reload()
  await expect(alice.getByRole('button', { name: /^Send/ })).toBeVisible()
  await alice.context().setOffline(false)
})
