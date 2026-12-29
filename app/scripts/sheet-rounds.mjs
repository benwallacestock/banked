// How many rounds a game of Flip 7 to 200 takes, by simulation, for the
// printable score sheet's MIN_ROUNDS (src/landing/sheetLayout.ts, and
// docs/sheet.md): `node scripts/sheet-rounds.mjs`. A rough model: the full
// deck (12 twelves down to one 1 and one 0, the five plus cards, the ×2, three
// each of Freeze, Flip Three and Second Chance), each player drawing until
// their hand scores at least `stop`, seven numbers or a bust; Freeze banks
// the hand, Flip Three draws three more, Second Chance saves one bust.
const deck0 = []
for (let n = 1; n <= 12; n++) for (let i = 0; i < n; i++) deck0.push(n)
deck0.push(0)
for (const p of [2, 4, 6, 8, 10]) deck0.push(`+${p}`)
deck0.push('x2')
for (let i = 0; i < 3; i++) deck0.push('F', 'T', 'S')
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
function score(h) {
  let n = 0
  for (const x of h.nums) n += x
  if (h.x2) n *= 2
  n += h.plus
  if (h.nums.size === 7) n += 15
  return n
}
function game(players, stop) {
  const totals = Array(players).fill(0)
  let deck = shuffle([...deck0])
  let rounds = 0
  const draw = () => {
    if (!deck.length) deck = shuffle([...deck0])
    return deck.pop()
  }
  while (Math.max(...totals) < 200 && rounds < 60) {
    rounds++
    for (let p = 0; p < players; p++) {
      const h = { nums: new Set(), plus: 0, x2: false, second: false }
      let bust = false,
        done = false,
        extra = 0
      while (!done) {
        const c = draw()
        if (typeof c === 'number') {
          if (h.nums.has(c)) {
            if (h.second) h.second = false
            else {
              bust = true
              done = true
            }
          } else {
            h.nums.add(c)
            if (h.nums.size === 7) done = true
          }
        } else if (c === 'x2') h.x2 = true
        else if (c[0] === '+') h.plus += +c.slice(1)
        else if (c === 'S') h.second = true
        else if (c === 'F') done = true
        else if (c === 'T') extra += 3
        if (!done && extra > 0) {
          extra--
          continue
        }
        if (!done && score(h) >= stop) done = true
      }
      if (!bust) totals[p] += score(h)
    }
  }
  return rounds
}
for (const stop of [20, 25, 30]) {
  const row = []
  for (const players of [2, 4, 6, 8, 12]) {
    const r = Array.from({ length: 4000 }, () => game(players, stop)).sort((a, b) => a - b)
    const q = (f) => r[Math.floor(f * (r.length - 1))]
    row.push(`${players}p median ${q(0.5)} p90 ${q(0.9)} p99 ${q(0.99)} max ${r.at(-1)}`)
  }
  console.log('stop at', stop, '|', row.join(' | '))
}
