export type DiagramStyle = 'pictures' | 'text' | 'off'

export function terminalOf(env: Record<string, string | undefined>): 'rex' | 'ghostty' | 'kitty' | undefined {
  // REX_TERM can give Rex another terminal's name in TERM, so check Rex first.
  if (env.TERM_PROGRAM === 'rex' || env.TERM === 'xterm-rex') return 'rex'
  if (env.TERM_PROGRAM === 'ghostty' || env.TERM === 'xterm-ghostty') return 'ghostty'
  if (env.TERM?.includes('kitty') || env.KITTY_WINDOW_ID) return 'kitty'
  return undefined
}

// Claude Code 2.1.358 goes by the terminal's name and shows an Image's alt text
// in Rex unless CLAUDE_CODE_FORCE_TERMINAL_IMAGES is 1. A mod is not told, so
// the check is made here. It can go once Claude Code accepts Rex
// (anthropics/claude-code#112838).
export function needsImageVariable(env: Record<string, string | undefined>): boolean {
  return !env.TMUX && terminalOf(env) === 'rex' && env.CLAUDE_CODE_FORCE_TERMINAL_IMAGES !== '1'
}

// Pictures use kitty graphics Unicode placeholders. tmux does not pass them
// through.
export function showsPictures(env: Record<string, string | undefined>): boolean {
  return !env.TMUX && terminalOf(env) !== undefined && !needsImageVariable(env)
}

// How replies show their diagrams: pictures where the terminal can draw them,
// Unicode box drawing elsewhere. `mode` is the user's override: `on` always
// draws pictures, `text` always draws box drawing, `off` leaves the code
// blocks as written.
export function diagramStyle(env: Record<string, string | undefined>, mode: string): DiagramStyle {
  if (mode === 'off') return 'off'
  if (mode === 'text') return 'text'
  if (mode === 'on') return 'pictures'
  return showsPictures(env) ? 'pictures' : 'text'
}

const COLOR_KEYS = ['bg', 'fg', 'line', 'accent', 'muted', 'surface', 'border'] as const
export type ColorKey = (typeof COLOR_KEYS)[number]

// The `colors` option: `key=#rrggbb` pairs separated by spaces or commas,
// such as `accent=#d77757 line=#5c6370`. Unknown keys and malformed colors
// are dropped and named in `rejected`.
export function parseColors(text: string): { colors: Partial<Record<ColorKey, string>>; rejected: string[] } {
  const colors: Partial<Record<ColorKey, string>> = {}
  const rejected: string[] = []
  for (const pair of text.split(/[\s,;]+/).filter(Boolean)) {
    const [key, value] = pair.split('=')
    const name = (key ?? '').trim().toLowerCase() as ColorKey
    const color = (value ?? '').trim()
    if (COLOR_KEYS.includes(name) && /^#[0-9a-fA-F]{6}$/.test(color)) colors[name] = color.toLowerCase()
    else rejected.push(pair)
  }
  return { colors, rejected }
}
