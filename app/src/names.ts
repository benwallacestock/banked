import { legacyPersonId, nameKey, sameName } from './identity'

// The people from earlier games on this device, by their stable id and the
// name they go by now, offered in setup. Kept in their own storage key,
// apart from the game, so they never touch it. Version 1 kept names only:
// each becomes the person whose id is made from it (src/identity.ts).

export const NAMES_KEY = 'banked:names'
// People kept; setup offers the most recent of them.
const KEEP = 50

export interface Person {
  id: string
  name: string
}

interface StoredPerson extends Person {
  at: number
  // Added with sample games.
  sample?: true
}

interface StoredNames {
  version: 2
  // Most recent first.
  people: StoredPerson[]
}

// A seat left unnamed gets "Player 3"; that is not a name to remember.
const PLACEHOLDER = /^Player \d+$/

function read(storage: Storage | undefined): StoredPerson[] {
  try {
    const data = JSON.parse(storage?.getItem(NAMES_KEY) ?? 'null') as
      | StoredNames
      | { version: 1; names: Omit<StoredPerson, 'id'>[] }
      | null
    const valid = (n: Partial<StoredPerson> | null) => typeof n?.name === 'string' && typeof n.at === 'number'
    if (data?.version === 1 && Array.isArray(data.names))
      return data.names.filter(valid).map((n) => ({ ...n, id: legacyPersonId(n.name) }))
    if (data?.version === 2 && Array.isArray(data.people))
      return data.people.filter((n) => valid(n) && typeof n.id === 'string')
    return []
  } catch {
    return []
  }
}

function write(storage: Storage | undefined, people: StoredPerson[]) {
  try {
    storage?.setItem(NAMES_KEY, JSON.stringify({ version: 2, people: people.slice(0, KEEP) } satisfies StoredNames))
  } catch {
    // Storage full or blocked: the names are not remembered.
  }
}

// Rewrites version 1 as version 2, once.
export function migrateNames(storage: Storage | undefined) {
  try {
    if ((JSON.parse(storage?.getItem(NAMES_KEY) ?? 'null') as { version?: number } | null)?.version === 1)
      write(storage, read(storage))
  } catch {
    // Unreadable: left alone, and read as empty.
  }
}

// Most recent first.
export function loadPeople(storage: Storage | undefined): Person[] {
  return read(storage).map(({ id, name }) => ({ id, name }))
}

export function loadNames(storage: Storage | undefined): string[] {
  return read(storage).map((n) => n.name)
}

// The person remembered under this name, if any.
export function personNamed(storage: Storage | undefined, name: string): Person | undefined {
  return loadPeople(storage).find((p) => sameName(p.name, name))
}

// The players of a game that has started, as the most recent people.
export function rememberPeople(storage: Storage | undefined, people: readonly Person[], at = Date.now()) {
  const fresh = people
    .map((p) => ({ id: p.id, name: p.name.trim() }))
    .filter((p) => p.name && !PLACEHOLDER.test(p.name))
  const kept = read(storage).filter((n) => !fresh.some((f) => f.id === n.id || sameName(f.name, n.name)))
  write(storage, [...fresh.map((p) => ({ ...p, at })), ...kept])
}

// Names alone, each as the person already remembered under it or the one
// made from it.
export function rememberNames(storage: Storage | undefined, names: readonly string[], at = Date.now()) {
  const known = loadPeople(storage)
  rememberPeople(
    storage,
    names.map((name) => ({ id: known.find((p) => sameName(p.name, name))?.id ?? legacyPersonId(name), name })),
    at,
  )
}

export function forgetName(storage: Storage | undefined, name: string) {
  write(
    storage,
    read(storage).filter((n) => !sameName(n.name, name)),
  )
}

export function forgetPerson(storage: Storage | undefined, id: string) {
  write(
    storage,
    read(storage).filter((n) => n.id !== id),
  )
}

// A person's new name; and one person folded into another, who keeps their
// own name and the more recent of the two times.
export function renameInNames(storage: Storage | undefined, id: string, name: string) {
  write(
    storage,
    read(storage).map((n) => (n.id === id ? { ...n, name } : n)),
  )
}

export function mergeInNames(storage: Storage | undefined, from: string, to: string, name: string) {
  const all = read(storage)
  const a = all.find((n) => n.id === from)
  const b = all.find((n) => n.id === to)
  if (!a && !b) return
  const merged = { id: to, name, at: Math.max(a?.at ?? 0, b?.at ?? 0) }
  const rest = all.filter((n) => n.id !== from && n.id !== to)
  write(
    storage,
    [merged, ...rest].sort((x, y) => y.at - x.at),
  )
}

// What a seat's autocomplete offers: remembered names not at the table,
// those starting with what is typed first, then those containing it, most
// recent first within each; five at most. An empty seat gets the five most
// recent.
export const MATCHES = 5
export function matchNames(known: readonly string[], typed: string, seated: readonly string[]): string[] {
  const q = nameKey(typed)
  const free = known.filter((k) => !seated.some((s) => sameName(s, k)))
  if (!q) return free.slice(0, MATCHES)
  const starts = free.filter((k) => k.toLowerCase().startsWith(q))
  const contains = free.filter((k) => !k.toLowerCase().startsWith(q) && k.toLowerCase().includes(q))
  return [...starts, ...contains].slice(0, MATCHES)
}

// The people of sample games, marked, after the real ones; a name already
// remembered is left as it is. Returns each name's person.
export function addSampleNames(storage: Storage | undefined, names: readonly string[], at = 0): Person[] {
  const kept = read(storage)
  const fresh = names
    .filter((n) => !kept.some((k) => sameName(k.name, n)))
    .map((name) => ({ id: legacyPersonId(name), name, at, sample: true as const }))
  write(storage, [...kept, ...fresh])
  const all = [...kept, ...fresh]
  return names.map((name) => all.find((p) => sameName(p.name, name))!).map(({ id, name }) => ({ id, name }))
}

// Forgets the sample people that were never used for real.
export function removeSampleNames(storage: Storage | undefined) {
  write(
    storage,
    read(storage).filter((n) => !n.sample),
  )
}
