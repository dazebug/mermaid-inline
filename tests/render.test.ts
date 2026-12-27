import type { On } from 'claude-code'
import { expect, test, type Engine } from 'claude-code/testing'

const SESSION = { cwd: '/tmp', surface: 'terminal' as const, isInteractive: true }
const DIAGRAM = '```mermaid\ngraph LR\n  A --> B\n```'
const REPLY = 'Before.\n\n' + DIAGRAM + '\n\nAfter.'

// The engine beneath the plugin: no terminal variables, default settings, a
// cache that answers `cached` for every key (or holds nothing), and a message
// drawing that shows the text it was handed, a bullet marking the reply's
// first, or an engine element when `engineElement` is set.
function engine(on: On, cached?: unknown, options: { engineElement?: boolean; env?: Record<string, string> } = {}) {
  on('session.start', async ($, e) => ({ cwd: e.cwd }))
  on('env.get', async ($, e) => ({ value: options.env?.[e.name] }))
  on('settings.read', async () => ({ value: {} }))
  on('command.register', async ($, e) => ({ value: { command: e.name } }))
  on('clock.every', async () => ({ value: undefined }))
  on('fs.exists', async () => ({ value: cached !== undefined }))
  on('fs.read', async () => ({ value: JSON.stringify(cached) }))
  on('ui.render', { component: 'AssistantMessage' }, async ($, e) => {
    if (options.engineElement) return { type: 'engine', ref: 1 } as never
    return { type: 'Text', props: {}, children: [(e.props.isFirstOfReply ? '● ' : '') + e.props.text] }
  })
}

async function draw($: Engine, text: string, isFirstOfReply = true) {
  return $.ui.mount({ plugin: 'mermaid-inline', surface: 'terminal', component: 'AssistantMessage', props: { text, isFirstOfReply } })
}

const PICTURE = { file: '/tmp/diagram.png', columns: 40, rows: 9 }

async function rowsOf(ui: Awaited<ReturnType<typeof draw>>) {
  const drawn = await ui.drawn()
  return drawn.type === 'Box' ? (drawn.children ?? []) : []
}

const ENGINE_IN_GUTTER = [{ type: 'Box', props: { width: 2 } }, { type: 'Box', children: [{ type: 'engine', ref: 1 }] }]

test('a diagram that opens the reply starts with the blank row Claude Code puts above a reply', { options: { mode: 'on', font_metrics: 'manual' } }, async ($, on) => {
  engine(on, PICTURE)
  await $.session.start(SESSION)
  const ui = await draw($, DIAGRAM + '\n\nAfter.')
  expect((await rowsOf(ui))[0]).toMatchObject({ type: 'Box', props: { marginTop: 1 } })
})

test('a diagram in a part that does not open the reply brings its own blank row', { options: { mode: 'on', font_metrics: 'manual' } }, async ($, on) => {
  engine(on, PICTURE)
  await $.session.start(SESSION)
  const ui = await draw($, DIAGRAM, false)
  expect((await rowsOf(ui))[0]).toMatchObject({ type: 'Box', props: { marginTop: 1 } })
})

test('a block Claude Code draws gets the gutter whenever it does not open the reply', { options: { mode: 'on', font_metrics: 'manual' } }, async ($, on) => {
  engine(on, PICTURE, { engineElement: true })
  await $.session.start(SESSION)
  const ui = await draw($, REPLY, false)
  const first = (await rowsOf(ui))[0]
  expect((first as { props?: { marginTop?: number } } | undefined)?.props?.marginTop ?? 0).toBe(0)
  expect(first).toMatchObject({ type: 'Box', props: { flexDirection: 'row' }, children: ENGINE_IN_GUTTER })
})

test('a tree from a mod below is placed as it comes, with no margin added', { options: { mode: 'on', font_metrics: 'manual' } }, async ($, on) => {
  engine(on, PICTURE)
  await $.session.start(SESSION)
  const ui = await draw($, REPLY)
  expect((await rowsOf(ui))[2]).toMatchObject({ type: 'Text', children: ['After.'] })
})

test('a reply without a diagram is left to the engine', { options: { mode: 'on', font_metrics: 'manual' } }, async ($, on) => {
  engine(on)
  await $.session.start(SESSION)
  const ui = await draw($, 'Just text.')
  expect((await ui.findAll({ type: 'Text' })).map(found => found.text)).toEqual(['● Just text.'])
})

test('a diagram still rendering shows its code block, and the text around it is drawn beneath', { options: { mode: 'on', font_metrics: 'manual' } }, async ($, on) => {
  engine(on)
  await $.session.start(SESSION)
  const ui = await draw($, REPLY)
  expect((await ui.findAll({ type: 'Text' })).map(found => found.text)).toEqual(['● Before.', DIAGRAM, 'After.'])
})

test('a drawn diagram replaces its code block with the picture', { options: { mode: 'on', font_metrics: 'manual' } }, async ($, on) => {
  engine(on, { file: '/tmp/diagram.png', columns: 40, rows: 9 })
  await $.session.start(SESSION)
  const ui = await draw($, REPLY)
  const image = await ui.find({ type: 'Image' })
  expect(image?.props).toMatchObject({ source: { file: '/tmp/diagram.png', format: 'png' }, columns: 40, rows: 9 })
  const texts = (await ui.findAll({ type: 'Text' })).map(found => found.text)
  expect(texts).toContain('● Before.')
  expect(texts).toContain('After.')
  expect(texts).not.toContain(DIAGRAM)
})

test('a diagram that opens the reply carries the bullet', { options: { mode: 'on', font_metrics: 'manual' } }, async ($, on) => {
  engine(on, { file: '/tmp/diagram.png', columns: 40, rows: 9 })
  await $.session.start(SESSION)
  const ui = await draw($, DIAGRAM + '\n\nAfter.')
  const texts = (await ui.findAll({ type: 'Text' })).map(found => found.text)
  expect(texts).toEqual(['⏺', 'After.'])
})

const IN_LIST = '1. First\n   ```mermaid\n   graph LR\n     A --> B\n   ```\n\n   - more on the first\n2. Second'

test("a diagram in a list item is drawn at the item's indent, and the rest of the item beneath it", { options: { mode: 'on', font_metrics: 'manual' } }, async ($, on) => {
  engine(on, PICTURE, { engineElement: true })
  await $.session.start(SESSION)
  const ui = await draw($, IN_LIST)
  const [, diagram, rest, next] = await rowsOf(ui)
  expect(diagram).toMatchObject({ type: 'Box', props: { marginTop: 1 }, children: [{ type: 'Box', props: { width: 5 } }, { type: 'Box', props: { justifyContent: 'flex-start' } }] })
  expect(rest).toMatchObject({ type: 'Box', props: { flexDirection: 'row' }, children: [{ type: 'Box', props: { width: 5 } }, { type: 'Box', children: [{ type: 'engine', ref: 1 }] }] })
  expect(next).toMatchObject({ type: 'Box', props: { flexDirection: 'row' }, children: ENGINE_IN_GUTTER })
})

test('the rest of a list item after its diagram goes beneath without its indent, and a tree from a mod below is moved in by it', { options: { mode: 'on', font_metrics: 'manual' } }, async ($, on) => {
  engine(on, PICTURE)
  await $.session.start(SESSION)
  const ui = await draw($, IN_LIST)
  const rest = (await rowsOf(ui))[2]
  expect(rest).toMatchObject({ type: 'Box', props: { paddingLeft: 3 }, children: [{ type: 'Text', children: ['- more on the first'] }] })
})

test('a diagram in a list item still rendering shows its code block at the same indent', { options: { mode: 'on', font_metrics: 'manual' } }, async ($, on) => {
  engine(on)
  await $.session.start(SESSION)
  const ui = await draw($, IN_LIST)
  const block = (await rowsOf(ui))[1]
  expect(block).toMatchObject({ type: 'Box', props: { paddingLeft: 3 }, children: [{ type: 'Text', children: [DIAGRAM] }] })
})

test('in text mode a diagram is drawn as box drawing', { options: { mode: 'text' } }, async ($, on) => {
  engine(on, { text: '┌───┐\n│ A │\n└───┘', columns: 5, rows: 3 })
  await $.session.start(SESSION)
  const ui = await draw($, REPLY)
  expect((await ui.findAll({ type: 'Text' })).map(found => found.text)).toContain('┌───┐\n│ A │\n└───┘')
  expect(await ui.find({ type: 'Image' })).toBeUndefined()
})

test('a diagram that cannot be drawn keeps its code block', { options: { mode: 'on', font_metrics: 'manual' } }, async ($, on) => {
  engine(on, { error: 'Invalid mermaid header: "pie"' })
  await $.session.start(SESSION)
  const ui = await draw($, REPLY)
  expect((await ui.findAll({ type: 'Text' })).map(found => found.text)).toEqual(['● Before.', DIAGRAM, 'After.'])
})

test('with mode off a reply is drawn as written', { options: { mode: 'off' } }, async ($, on) => {
  engine(on, { file: '/tmp/diagram.png', columns: 40, rows: 9 })
  await $.session.start(SESSION)
  const ui = await draw($, REPLY)
  expect((await ui.findAll({ type: 'Text' })).map(found => found.text)).toEqual(['● ' + REPLY])
})

function probeResult(answer: object) {
  return { exitCode: 0, stdout: JSON.stringify(answer), stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
}

test('auto probes Rex before Ghostty and kitty', async ($, on) => {
  const cases: Record<string, string>[] = [
    { TERM_PROGRAM: 'rex' },
    { TERM: 'xterm-rex' },
    { TERM_PROGRAM: 'rex', KITTY_WINDOW_ID: '1' },
    { TERM_PROGRAM: 'rex', TERM: 'xterm-ghostty' },
  ]
  const options = { env: cases[0] }
  engine(on, undefined, options)
  const requests: string[] = []
  on('process.run', async ($, e) => {
    requests.push(JSON.parse(e.init?.stdin ?? '{}').terminal)
    return { value: probeResult({}) }
  })
  for (const env of cases) {
    options.env = { ...env, CLAUDE_CODE_FORCE_TERMINAL_IMAGES: '1' }
    await $.session.start(SESSION)
  }
  expect(requests).toEqual(['rex', 'rex', 'rex', 'rex'])
})

test('Rex keeps the configured cell and Claude Code colors when the probe cannot read them', async ($, on) => {
  engine(on, undefined, { env: { TERM_PROGRAM: 'rex', CLAUDE_CODE_FORCE_TERMINAL_IMAGES: '1' } })
  on('process.run', async () => ({
    value: probeResult({
      cell: { ok: false, reason: "Rex's font settings can only be read on the Mac that runs Rex" },
      colors: { ok: false, reason: "the plugin does not read Rex's theme colors" },
    }),
  }))
  await $.session.start(SESSION)
  const { text } = await $.command.run({ command: 'mermaid-inline', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  expect(text).toContain('Diagrams: drawn as pictures')
  expect(text).toContain('Cell: height/width 2.125, 1.308 em tall')
  expect(text).toContain("Rex's font settings can only be read on the Mac that runs Rex); using the settings")
  expect(text).toContain("the plugin does not read Rex's theme colors); theme auto fits Claude Code's dark or light theme")
})

test('Rex explains how to enable pictures outside tmux', async ($, on) => {
  const options: { env: Record<string, string> } = { env: { TERM_PROGRAM: 'rex' } }
  engine(on, undefined, options)
  let calls = 0
  on('process.run', async () => {
    calls++
    return { value: probeResult({}) }
  })
  const command = {
    command: 'mermaid-inline',
    args: '',
    origin: { kind: 'composer' as const },
    presentation: { isFullscreen: false, columns: 80 },
  }
  await $.session.start(SESSION)
  expect(calls).toBe(0)
  expect((await $.command.run(command)).text).toBe([
    'Diagrams: drawn as Unicode box drawing (Claude Code shows no pictures in Rex unless CLAUDE_CODE_FORCE_TERMINAL_IMAGES is 1)',
    'To turn pictures on, add this line to ~/.zshenv and start Claude Code in a new Rex tab: [[ $TERM_PROGRAM == rex ]] && export CLAUDE_CODE_FORCE_TERMINAL_IMAGES=1',
  ].join('\n'))

  options.env = { TERM_PROGRAM: 'rex', CLAUDE_CODE_FORCE_TERMINAL_IMAGES: '1', TMUX: '/tmp/tmux/default,1,0' }
  await $.session.start(SESSION)
  expect(calls).toBe(0)
  expect((await $.command.run(command)).text).toBe('Diagrams: drawn as Unicode box drawing (this terminal shows no kitty-graphics pictures)')
})
