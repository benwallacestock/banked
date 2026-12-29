// Turns the phone's captures into a test set for `banked-eval-hands`: a
// folder of photos with a labels.csv in the format training/README.md gives.
//
//   node scripts/captures-to-testset.mjs <captures folder> <test set folder> [--layout overlapped|spread]
//
// A capture is a labelled photo when the entry screen saved its hand (its
// label is the cards saved), or, from the old scan page, when the player
// marked its reading Right or corrected it: its label is the cards as they
// left them. Captures with no verdict, marked Wrong without
// a correction, or labelled a bust are skipped, as are captures whose photo is
// missing. A bust cannot be written: labels.csv refuses a number twice, and a
// bust the scan missed has an incomplete card list.
//
// The captures do not record how the cards lay, and labels.csv accepts only
// spread or overlapped, so every row gets --layout (default overlapped);
// edit the rows of spread hands by hand if the gate needs them apart.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const LAYOUTS = ['spread', 'overlapped']

// Every capture's metadata under a folder (any depth), with its photo's path.
export function readCaptures(dir) {
  const found = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...readCaptures(path))
    else if (entry.name.endsWith('.json')) {
      const photo = path.replace(/\.json$/, '.jpg')
      try {
        found.push({ meta: JSON.parse(readFileSync(path, 'utf8')), photo: existsSync(photo) ? photo : null })
      } catch {
        found.push({ meta: { id: basename(path, '.json') }, photo: null, unreadable: true })
      }
    }
  }
  return found.sort((a, b) => String(a.meta.id).localeCompare(String(b.meta.id)))
}

// Which captures become rows, and why the others do not.
export function testsetRows(captures, layout = 'overlapped') {
  if (!LAYOUTS.includes(layout)) throw new Error(`layout must be ${LAYOUTS.join(' or ')}`)
  const rows = []
  const skipped = []
  for (const { meta, photo, unreadable } of captures) {
    const id = meta.id
    const labelled = meta.saved === true || meta.verdict === 'right' || meta.corrected === true
    let reason = null
    if (unreadable) reason = 'unreadable metadata'
    else if (!photo) reason = 'no photo'
    else if (!labelled) reason = meta.verdict === 'wrong' ? 'marked wrong, not corrected' : 'no verdict'
    else if (!meta.label || !Array.isArray(meta.label.cards)) reason = 'no label'
    else if (meta.label.bust) reason = 'a bust'
    if (reason) {
      skipped.push({ id, reason })
      continue
    }
    rows.push({ photo: `${id}.jpg`, source: photo, layout, cards: meta.label.cards.filter((c) => c !== 'back') })
  }
  return { rows, skipped }
}

// labels.csv as training/README.md defines it; class names are accepted spellings.
export function labelsCsv(rows) {
  const lines = [
    'photo,layout,cards',
    ...rows.map((r) => `${r.photo},${r.layout},${r.cards.length > 0 ? r.cards.join(' ') : '-'}`),
  ]
  return `${lines.join('\n')}\n`
}

function main(argv) {
  const args = argv.filter((a) => !a.startsWith('--'))
  const layoutAt = argv.indexOf('--layout')
  const layout = layoutAt >= 0 ? argv[layoutAt + 1] : 'overlapped'
  if (layoutAt >= 0) args.splice(args.indexOf(layout), 1)
  const [from, to] = args
  if (!from || !to) {
    console.error(
      'usage: node scripts/captures-to-testset.mjs <captures folder> <test set folder> [--layout overlapped|spread]',
    )
    process.exit(2)
  }
  const { rows, skipped } = testsetRows(readCaptures(from), layout)
  mkdirSync(to, { recursive: true })
  for (const row of rows) {
    const target = join(to, row.photo)
    if (!existsSync(target) || statSync(target).size !== statSync(row.source).size) copyFileSync(row.source, target)
  }
  writeFileSync(join(to, 'labels.csv'), labelsCsv(rows))
  const reasons = {}
  for (const s of skipped) reasons[s.reason] = (reasons[s.reason] ?? 0) + 1
  console.log(`${rows.length} labelled photos written to ${to} (layout ${layout} for all)`)
  for (const [reason, n] of Object.entries(reasons)) console.log(`skipped ${n}: ${reason}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2))
