// Run with `node --test tests/*.test.mjs`; `claude plugin test` runs the *.test.ts files.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { findFontFile, ghosttyCell, parseGhosttyConfig, parseRexPreferences, readFontMetrics, terminalCell } from '../bin/font-metrics.mjs'

const FIRA_CODE = { unitsPerEm: 1950, ascent: 1800, descent: -600, lineGap: 0, maxAsciiAdvance: 1200 }
const JETBRAINS_MONO = { unitsPerEm: 1000, ascent: 1020, descent: -300, lineGap: 0, maxAsciiAdvance: 600 }

test('Ghostty cells are the rounded line height over the rounded widest ASCII advance', () => {
  // Fira Code at 12pt on a 2x display: a 15 x 30 px cell, baseline 7 px from the bottom.
  assert.deepEqual(ghosttyCell(FIRA_CODE, 12, 2), { cell_aspect: 2, baseline: 23 / 30, line_height: 30 / 24 })
  // JetBrains Mono at 13pt on a 2x display: a 16 x 34 px cell, baseline 8 px from the bottom.
  assert.deepEqual(ghosttyCell(JETBRAINS_MONO, 13, 2), { cell_aspect: 34 / 16, baseline: 26 / 34, line_height: 34 / 26 })
})

test('the first non-empty font-family is the primary font, and the last font-size wins', () => {
  const config = [
    '# comment',
    'font-family = "Fira Code"',
    'font-family = D2Coding',
    'font-size = 12',
    'font-size = 14.5',
  ].join('\n')
  assert.deepEqual(parseGhosttyConfig(config), { fontFamily: 'Fira Code', fontSize: 14.5 })
  assert.deepEqual(parseGhosttyConfig('font-family = A\nfont-family =\nfont-family = B'), { fontFamily: 'B', fontSize: undefined })
  assert.deepEqual(parseGhosttyConfig('theme = dark'), { fontFamily: undefined, fontSize: undefined })
})

const firaFile = [path.join(os.homedir(), 'Library/Fonts/FiraCode-Regular.ttf'), '/usr/share/fonts/truetype/firacode/FiraCode-Regular.ttf'].find(file => fs.existsSync(file))

test('a font file yields the metrics Ghostty reads', { skip: firaFile === undefined && 'Fira Code is not installed' }, () => {
  assert.deepEqual(readFontMetrics(firaFile), FIRA_CODE)
})

test('a family name finds its regular face among the font folders', { skip: firaFile === undefined && 'Fira Code is not installed' }, () => {
  assert.equal(findFontFile('Fira Code', [path.dirname(firaFile)]), firaFile)
  assert.equal(findFontFile('No Such Font', [path.dirname(firaFile)]), undefined)
})

test('Rex preferences parse family and numeric point size', () => {
  for (const size of ['14', '14.5']) {
    assert.deepEqual(parseRexPreferences({ 'Workspace.terminalFontName': 'Fira Code', 'Workspace.terminalFontPointSize': size }), {
      fontFamily: 'Fira Code',
      fontSize: Number(size),
    })
  }
  for (const prefs of [{}, { 'Workspace.terminalFontName': '', 'Workspace.terminalFontPointSize': '' }, { 'Workspace.terminalFontPointSize': 'large' }]) {
    assert.deepEqual(parseRexPreferences(prefs), { fontFamily: undefined, fontSize: undefined })
  }
})

test('Rex measures Fira Code at 12pt when point size is unset', { skip: process.platform !== 'darwin' || (!firaFile && 'Fira Code is not installed') }, () => {
  for (const points of [undefined, '14.5']) {
    const size = Number(points ?? 12)
    const readPreference = name => name === 'Workspace.terminalFontName' ? 'Fira Code' : points
    assert.deepEqual(terminalCell({ terminal: 'rex', platform: 'darwin', readPreference }), {
      ok: true,
      family: 'Fira Code',
      file: firaFile,
      size,
      ...ghosttyCell(FIRA_CODE, size, 2),
    })
  }
})

test('Rex uses Menlo when its family is unset and explains missing fonts', () => {
  if (process.platform === 'darwin') {
    const cell = terminalCell({ terminal: 'rex', readPreference: () => undefined })
    assert.equal(cell.ok, true)
    assert.equal(cell.family, 'Menlo')
    assert.equal(cell.size, 12)
  }
  const missing = terminalCell({ terminal: 'rex', platform: 'darwin', readPreference: () => 'Example Missing Font' })
  assert.deepEqual(missing, { ok: false, reason: 'font "Example Missing Font" not found in the font folders' })
})

test('Rex skips defaults outside macOS', () => {
  const readPreference = () => assert.fail('defaults must not run')
  assert.deepEqual(terminalCell({ terminal: 'rex', platform: 'linux', readPreference }), {
    ok: false,
    reason: "Rex's font settings can only be read on the Mac that runs Rex",
  })
})

test('Rex defaults status 1 means missing and other errors reach settle', { skip: process.platform !== 'darwin' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rex-defaults-'))
  const defaults = path.join(dir, 'defaults')
  try {
    const probe = status => {
      fs.writeFileSync(defaults, '#!/bin/sh\n[ "$1" = read ] && [ "$2" = com.superlogical.rex ] || exit 3\ncase "$3" in\nWorkspace.terminalFontName) exit 1 ;;\nWorkspace.terminalFontPointSize) exit ' + status + ' ;;\n*) exit 3 ;;\nesac\n', { mode: 0o700 })
      return JSON.parse(execFileSync(process.execPath, ['bin/terminal.mjs'], {
        cwd: new URL('..', import.meta.url),
        env: { ...process.env, PATH: dir },
        input: JSON.stringify({ terminal: 'rex' }),
      }))
    }
    const missing = probe(1)
    assert.equal(missing.cell.ok, true)
    assert.equal(missing.cell.family, 'Menlo')
    assert.equal(missing.cell.size, 12)
    const failed = probe(2)
    assert.equal(failed.cell.ok, false)
    assert.match(failed.cell.reason, /Command failed: defaults read com\.superlogical\.rex Workspace\.terminalFontPointSize/)
    assert.deepEqual(failed.colors, missing.colors)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
