import { loadHistory, mergeInHistory, migrateHistory, renameInHistory } from './history'
import { personOf, sameName } from './identity'
import { loadPeople, mergeInNames, migrateNames, type Person, renameInNames } from './names'

// Renaming and merging people across what this device keeps: the
// remembered names and every finished game. The game in progress follows
// through the reducer (renamePerson, mergePerson).

// Once, as the app starts: the remembered names and the history as version
// 2, every player with a person id.
export function migratePeople(storage: Storage | undefined) {
  migrateNames(storage)
  migrateHistory(storage)
}

// Everyone this device knows: the remembered people, then anyone else from
// a finished game, under the name they last went by.
export function knownPeople(storage: Storage | undefined): Person[] {
  const people = new Map(loadPeople(storage).map((p) => [p.id, p]))
  for (const { game } of loadHistory(storage))
    for (const player of game.players) {
      const id = personOf(player)
      if (!people.has(id)) people.set(id, { id, name: player.name })
    }
  return [...people.values()]
}

// Another person who already goes by this name, if any.
export function otherNamed(storage: Storage | undefined, name: string, except: string): Person | undefined {
  return knownPeople(storage).find((p) => p.id !== except && sameName(p.name, name))
}

export function renamePerson(storage: Storage | undefined, id: string, name: string) {
  renameInNames(storage, id, name)
  renameInHistory(storage, id, name)
}

// One person folded into another: their games, records and name become one
// under the other's id and name.
export function mergePeople(storage: Storage | undefined, from: string, into: Person) {
  mergeInNames(storage, from, into.id, into.name)
  mergeInHistory(storage, from, into.id, into.name)
}
