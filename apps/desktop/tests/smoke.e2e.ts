/**
 * Desktop shell smoke (Playwright Electron): the real Electron app spawns the
 * real desktop-profile host (its own child process) and boots the harness GUI
 * in fixture mode. Keyless: the fixture carrier replaces the model wire, so no
 * DEEPSEEK_API_KEY is needed. Requires a built repo (`pnpm run build`); run
 * through `pnpm run test:desktop`.
 */

import { mkdtemp, rm, writeFile, mkdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { afterEach, describe, expect, it } from 'vitest'

const APP_DIR = fileURLToPath(new URL('..', import.meta.url))

let app: ElectronApplication | undefined
let home: string | undefined

afterEach(async () => {
  if (app !== undefined) {
    await app.close().catch(() => {})
    app = undefined
  }
  if (home !== undefined) {
    await rm(home, { recursive: true, force: true }).catch(() => {})
    home = undefined
  }
})

/**
 * Launch the desktop app in fixture mode against an isolated harness home.
 * @returns the running application and its first window.
 */
async function launchDesktop(): Promise<{ app: ElectronApplication; page: Page }> {
  home = await mkdtemp(join(tmpdir(), 'dsh-desktop-e2e-'))
  app = await electron.launch({
    args: ['.'],
    cwd: APP_DIR,
    env: {
      ...process.env as Record<string, string>,
      DSH_HOME: home,
      DSH_DESKTOP_FIXTURE: '1',
      DSH_TELEMETRY_DISABLED: '1',
      DSH_HOST_NODE: process.env.DSH_HOST_NODE ?? process.execPath,
    },
    timeout: 120_000,
  })
  const page = await app.firstWindow()
  return { app, page }
}

describe('desktop shell smoke', () => {
  it('boots the harness GUI in the desktop window', async () => {
    const { app, page } = await launchDesktop()
    // The settled three-column frame is the shell's settled-flip signal (same
    // marker the browser lane waits on).
    await page.waitForSelector('[class*="frame"]', { timeout: 90_000 })
    expect(page.url()).toMatch(/^dsh-app:\/\/app\//)
    // The first-run welcome notice overlays the composer; acknowledging it and
    // seeing it disappear proves the full plugin tree (i18n, conversation,
    // connection carrier included) settled and interactive.
    const continueButton = page.getByRole('button', { name: '继续', exact: true })
    if (await continueButton.count() > 0) {
      await continueButton.click()
      await continueButton.waitFor({ state: 'detached', timeout: 15_000 })
    }
    // The conversation composer's placeholder is locale-dependent; any textbox
    // in the settled frame is the composer-or-search surface.
    expect(await page.getByRole('textbox').count()).toBeGreaterThan(0)
    // Phase 1 shell surfaces: exactly one window is up (the tray and the
    // application menu are native and not enumerable from the renderer; their
    // templates are covered by the shell unit tests).
    expect(app.windows().length).toBe(1)
  }, 120_000)

  it('opens the command palette with session-jump rows', async () => {
    const { page } = await launchDesktop()
    await page.waitForSelector('[class*="frame"]', { timeout: 90_000 })
    const continueButton = page.getByRole('button', { name: '继续', exact: true })
    if (await continueButton.count() > 0) {
      await continueButton.click()
      await continueButton.waitFor({ state: 'detached', timeout: 15_000 })
    }
    // P2-A: the palette overlay listens for the page-level open event (the
    // native Cmd/Ctrl+K accelerator lands on the same event via the shell's
    // menu-action broadcast, which synthetic input cannot reach). Focus the
    // composer first so the input overlay slot is live, then open the palette.
    const composer = page.getByRole('textbox').first()
    await composer.focus()
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('dsh-palette-open'))
    })
    await page.getByRole('dialog', { name: 'Command palette' }).waitFor({ timeout: 15_000 })
    // Three action rows plus the fixture's three non-blank sessions as jump
    // rows (marked with the ⇥ glyph) — proves the sessions seam feeds the
    // palette end to end.
    expect(await page.getByRole('option').count()).toBeGreaterThanOrEqual(4)
    expect(await page.getByText('⇥').count()).toBeGreaterThanOrEqual(1)
  }, 120_000)

  it('reviews a settled edit diff and reverts one hunk', async () => {
    const { page } = await launchDesktop()
    await page.waitForSelector('[class*="frame"]', { timeout: 90_000 })
    const continueButton = page.getByRole('button', { name: '继续', exact: true })
    if (await continueButton.count() > 0) {
      await continueButton.click()
      await continueButton.waitFor({ state: 'detached', timeout: 15_000 })
    }
    // Open the fixture's resident session and ensure the CHAT view is active
    // (the per-session view selection persists in the app's userData store, so
    // an earlier run may have left the terminal tab selected).
    const sessionRow = page.getByText('Fixture 历史会话').first()
    await sessionRow.click()
    const chatTab = page.getByRole('tab', { name: '对话' })
    if (await chatTab.count() > 0) await chatTab.click()
    await page.locator('[data-tool="edit"]').first().waitFor({ timeout: 30_000 })
    // The resident fx-alpha history ends with edit sample turns (62 and 64);
    // the multi-hunk turn 64 carries two revertible hunks. Center the newest
    // edit row in the viewport (the sticky composer seat overlays the bottom
    // edge) and expand its disclosure (the review body lives in the expanded
    // region).
    const editRow = page.locator('[data-tool="edit"]').last()
    await editRow.evaluate((el) => { el.scrollIntoView({ block: 'center' }) })
    // The row's center is its file-path link (stopPropagation); click the
    // leading icon area of the disclosure row instead.
    await editRow.locator('[data-disclosure-row="true"]').click({ position: { x: 16, y: 12 } })
    const reject = editRow.getByRole('button', { name: 'Reject' }).first()
    await reject.waitFor({ timeout: 15_000 })
    await reject.click()
    // The fixture records the host.applyPatch hop and answers ok; the review
    // surface drops the reverted hunk and reports the count.
    await page.getByText('1 hunk reverted').waitFor({ timeout: 15_000 })
  }, 120_000)

  it('accepts a staged write through the review face', async () => {
    const { page } = await launchDesktop()
    await page.waitForSelector('[class*="frame"]', { timeout: 90_000 })
    const continueButton = page.getByRole('button', { name: '继续', exact: true })
    if (await continueButton.count() > 0) {
      await continueButton.click()
      await continueButton.waitFor({ state: 'detached', timeout: 15_000 })
    }
    // Open the fixture's resident session and ensure the CHAT view is active.
    const sessionRow = page.getByText('Fixture 历史会话').first()
    await sessionRow.click()
    const chatTab = page.getByRole('tab', { name: '对话' })
    if (await chatTab.count() > 0) await chatTab.click()
    // The alpha history's staged write (turn 75) is the last write row; its
    // result view carries staged:true, so the review face labels it and Accept
    // lands the hunk through host.applyPatch(apply).
    const writeRow = page.locator('[data-tool="write"]').last()
    await writeRow.waitFor({ timeout: 30_000 })
    await writeRow.evaluate((el) => { el.scrollIntoView({ block: 'center' }) })
    await writeRow.locator('[data-disclosure-row="true"]').click({ position: { x: 16, y: 12 } })
    await writeRow.getByText('staged — awaiting approval').waitFor({ timeout: 15_000 })
    const accept = writeRow.getByRole('button', { name: 'Accept' }).first()
    await accept.click()
    // The fixture records the host.applyPatch apply hop and answers ok; the
    // review surface marks the hunk accepted.
    await writeRow.getByText('accepted').first().waitFor({ timeout: 15_000 })
  }, 120_000)

  it('opens a terminal panel tab, runs a command, and sees the echo', async () => {
    const { page } = await launchDesktop()
    await page.waitForSelector('[class*="frame"]', { timeout: 90_000 })
    const continueButton = page.getByRole('button', { name: '继续', exact: true })
    if (await continueButton.count() > 0) {
      await continueButton.click()
      await continueButton.waitFor({ state: 'detached', timeout: 15_000 })
    }
    // Open the fixture's resident session so the conversation header renders.
    await page.getByText('Fixture 历史会话').first().click()
    // The conversation header's view tabs include the terminal panel (the
    // tab bar renders role=tab buttons; plain getByRole('button') would hit
    // a hidden duplicate).
    await page.getByRole('tab', { name: '终端' }).click()
    await page.getByRole('button', { name: '打开终端' }).click()
    // The fixture answers terminal.open with a canned MOTD that the panel's
    // read poll renders into xterm.
    await page.getByText('fixture shell ready').waitFor({ timeout: 15_000 })
    // Type a command; xterm forwards input, terminal.send echoes through the
    // fixture, and the poll paints it back. Focus the terminal surface first
    // so keystrokes reach xterm.
    await page.locator('.xterm').first().click()
    await page.keyboard.type('echo hi')
    await page.keyboard.press('Enter')
    await page.getByText('echo: echo hi').waitFor({ timeout: 15_000 })
  }, 120_000)

  it('references a workspace file through the @ codebase source and sends it', async () => {
    const { page } = await launchDesktop()
    await page.waitForSelector('[class*="frame"]', { timeout: 90_000 })
    const continueButton = page.getByRole('button', { name: '继续', exact: true })
    if (await continueButton.count() > 0) {
      await continueButton.click()
      await continueButton.waitFor({ state: 'detached', timeout: 15_000 })
    }
    // Open the fixture's resident session so the composer is session-bound.
    await page.getByText('Fixture 历史会话').first().click()
    // The per-session view selection persists in the app's userData store, so
    // an earlier run may have left the trajectory or terminal tab selected;
    // the chat view owns the composer and the rendered user message.
    const chatTab = page.getByRole('tab', { name: '对话' })
    if (await chatTab.count() > 0) await chatTab.click()
    // The resident fixture interactions (one question set + one approval) take
    // over the composer seat; dismiss them so the ordinary composer resumes.
    const dismissQuestions = page.getByRole('button', { name: '放弃整组问题' })
    if (await dismissQuestions.count() > 0) {
      await dismissQuestions.click()
      await dismissQuestions.waitFor({ state: 'detached', timeout: 15_000 })
    }
    const allowOnce = page.getByRole('button', { name: '允许一次' })
    if (await allowOnce.count() > 0) {
      await allowOnce.click()
      await allowOnce.waitFor({ state: 'detached', timeout: 15_000 })
    }
    const composer = page.locator('textarea:enabled').first()
    await composer.waitFor({ timeout: 15_000 })
    await composer.focus()
    // The '@' trigger surfaces the codebase group from host.search over the
    // session's cwd; the fixture answers with canned workspace files.
    await page.keyboard.type('@src')
    const option = page.getByRole('option', { name: /src\/main\.ts/ }).first()
    await option.waitFor({ timeout: 15_000 })
    await option.click()
    // The pick inserted a reference chip carrying the relative path.
    await page.locator('[data-decoration="chip"]', { hasText: 'src/main.ts' }).waitFor({ timeout: 15_000 })
    // Sending serializes the chip into the model form; the conversation
    // renders the user message with the injected <file> reference. The option
    // click moved focus off the composer, so return it before Enter.
    await composer.focus()
    await page.keyboard.press('Enter')
    await page.getByText('<file>src/main.ts</file>').waitFor({ timeout: 15_000 })
  }, 120_000)

  it('renders the subagent tree tab and jumps to a child transcript', async () => {
    const { page } = await launchDesktop()
    await page.waitForSelector('[class*="frame"]', { timeout: 90_000 })
    const continueButton = page.getByRole('button', { name: '继续', exact: true })
    if (await continueButton.count() > 0) {
      await continueButton.click()
      await continueButton.waitFor({ state: 'detached', timeout: 15_000 })
    }
    // Open the fixture's resident session and switch to the subagent view tab.
    await page.getByText('Fixture 历史会话').first().click()
    await page.getByRole('tab', { name: '子代理' }).click()
    // The fixture catalog serves a running continuable branch plus a finished
    // one-shot task; both rows render with their status dots.
    await page.getByText('并行 worker A').waitFor({ timeout: 15_000 })
    await page.getByText('并行任务 B').waitFor({ timeout: 15_000 })
    await page.locator('[data-subagent-row][data-activity="running"]').waitFor({ timeout: 15_000 })
    // Jump to the finished one-shot child: the read-only composer takeover
    // proves the transcript navigation landed on the child.
    await page.getByText('并行任务 B').click()
    await page.getByText('一次性子代理记录').waitFor({ timeout: 15_000 })
  }, 120_000)

  it('opens a file in the built-in editor, edits, and saves', async () => {
    const { page } = await launchDesktop()
    await page.waitForSelector('[class*="frame"]', { timeout: 90_000 })
    const continueButton = page.getByRole('button', { name: '继续', exact: true })
    if (await continueButton.count() > 0) {
      await continueButton.click()
      await continueButton.waitFor({ state: 'detached', timeout: 15_000 })
    }
    // Open the fixture's resident session and switch to the editor view tab.
    await page.getByText('Fixture 历史会话').first().click()
    await page.getByRole('tab', { name: '编辑器' }).click()
    // The fixture serves a canned workspace tree; expand src and open main.ts.
    await page.getByText('README.md').waitFor({ timeout: 15_000 })
    await page.getByText('src').click()
    await page.getByText('main.ts').waitFor({ timeout: 15_000 })
    await page.getByText('main.ts').click()
    // The CodeMirror surface renders the file content.
    const cm = page.locator('.cm-content').first()
    await cm.waitFor({ timeout: 15_000 })
    await page.getByText(/fixture main/).waitFor({ timeout: 15_000 })
    // Type into the editor: the document becomes dirty and the Save button
    // enables.
    await cm.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('// edited by e2e\n')
    await page.locator('[data-editor-dirty]').waitFor({ timeout: 15_000 })
    // Save through host.writeFile; the fixture records the write and the
    // panel reports saved.
    await page.getByRole('button', { name: '保存' }).click()
    await page.locator('[data-editor-saved]').waitFor({ timeout: 15_000 })
  }, 120_000)

  it('exports a diagnostic bundle with redacted credentials', async () => {
    const { app, page } = await launchDesktop()
    await page.waitForSelector('[class*="frame"]', { timeout: 90_000 })
    // Seed the temp harness home with a session marker, settings, and a
    // credential value, then drive the fixture lane's main-process collector
    // hook (native save dialogs are not DOM-reachable).
    await mkdir(join(home!, 'sessions', 's-e2e'), { recursive: true })
    await writeFile(join(home!, 'sessions', 's-e2e', 'events.jsonl'), '[]')
    await writeFile(join(home!, 'settings.yaml'), 'ns: e2e\n')
    await writeFile(join(home!, '.credentials.yaml'), 'DEEPSEEK_API_KEY: sk-e2e-secret\n')
    const zipPath = join(home!, 'diagnostics-e2e.zip')
    const result = await app.evaluate(async ({ }, arg) => {
      const hook = (globalThis as unknown as Record<string, unknown>).__dshDesktopDiagnostics as
        | { collect: (zipPath: string) => Promise<readonly string[]> }
        | undefined
      if (hook === undefined) return { ok: false as const, reason: 'hook missing' }
      const entries = await hook.collect(arg.zipPath)
      return { ok: true as const, entries }
    }, { zipPath })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.entries).toContain('sessions/s-e2e/events.jsonl')
      expect(result.entries).toContain('settings.yaml')
      expect(result.entries).toContain('credentials.md')
      expect(result.entries).not.toContain('.credentials.yaml')
    }
    // The zip itself landed and is non-empty.
    const info = await stat(zipPath)
    expect(info.size).toBeGreaterThan(0)
  }, 120_000)
})
