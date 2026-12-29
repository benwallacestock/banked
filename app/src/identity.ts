import type { Player } from './game'

// A person: the same player across games, under a stable id, whatever name
// they go by now. A player in a game carries their person's id beside the
// game's own player id (which the rounds are keyed by). Data from before ids
// existed gets one made from the name, trimmed and in lower case, so the
// same name in any game, in the remembered names and in a game in progress
// is one person, and each store can be read on its own.

export function nameKey(name: string): string {
  return name.trim().toLowerCase()
}

export function sameName(a: string, b: string): boolean {
  return nameKey(a) === nameKey(b)
}

export function legacyPersonId(name: string): string {
  return `n-${nameKey(name)}`
}

export function personOf(player: Pick<Player, 'name' | 'person'>): string {
  return player.person ?? legacyPersonId(player.name)
}

export function newPersonId(): string {
  return `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}
