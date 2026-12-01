import { readFile, writeFile } from 'node:fs/promises'
import { baseCards, canonicalGameContentName } from '../src/game/catalog.ts'

type ProvidedCard = { id: string; items: string[] }
type ImportedCard = { id: string; items: string[]; sourceIds: string[] }

const inputPath = process.argv[2]
const outputPath = process.argv[3]
if (!inputPath || !outputPath) throw new Error('Uso: node --experimental-strip-types scripts/prepare-provided-catalog.ts <fonte.json> <destino.json>')
const input: unknown = JSON.parse(await readFile(inputPath, 'utf8'))
if (!Array.isArray(input) || input.some((card: ProvidedCard) => !card || typeof card.id !== 'string' || !Array.isArray(card.items) || card.items.length !== 5 || card.items.some((word) => typeof word !== 'string' || !word.trim()))) {
  throw new Error('A fonte tem uma carta inválida ou sem cinco conteúdos.')
}

const existingWords = baseCards.flatMap((card) => card.items.map((item) => item.word))
const source = input as ProvidedCard[]
const sourceNames = new Set([...existingWords, ...source.flatMap((card) => card.items)].map(canonicalGameContentName))
// Variantes confirmadas e descrições de um estado passageiro não são novos conteúdos.
const excludedVariants = new Set(['martin luther king', 'paulo de tarso', 'recife de coral'])
const wanted = 1000 - baseCards.length
if (wanted < 0) throw new Error('O catálogo atual já ultrapassa a meta.')
const seen = new Set<string>()
const semanticKeys = new Set<string>()
const numericBases = new Map<string, boolean>()
const prefixGroups = new Map<string, string[]>()

function semanticKey(word: string): string {
  return canonicalGameContentName(word)
    .replace(/\b(?:de|do|da|dos|das)\b/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}

function distanceAtMostTwo(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 2) return false
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(current[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    previous = current
  }
  return previous[b.length]! <= 2
}

function conflicts(word: string): boolean {
  const name = canonicalGameContentName(word)
  const withoutState = name.replace(/\s+(?:partida|partido|desligada|desligado|ligada|ligado|cheio|cheia|vazio|vazia|cortada|cortado|assada|assado|cozida|cozido|quebrada|quebrado|molhada|molhado|rasgada|rasgado|amassada|amassado)$/u, '')
  const semantic = semanticKey(word)
  const base = canonicalGameContentName(word.replace(/\s+\d+\s*$/u, ''))
  const numbered = /\s+\d+\s*$/u.test(word)
  if (!name || excludedVariants.has(name) || (withoutState !== name && sourceNames.has(withoutState)) || seen.has(name) || semanticKeys.has(semantic)) return true
  const existingNumber = numericBases.get(base)
  if (existingNumber !== undefined && (existingNumber || numbered)) return true
  if (name.length >= 6 && (prefixGroups.get(name.slice(0, 4)) ?? []).some((other) => distanceAtMostTwo(name, other))) return true
  return false
}

function reserve(word: string): void {
  const name = canonicalGameContentName(word)
  const numbered = /\s+\d+\s*$/u.test(word)
  const base = canonicalGameContentName(word.replace(/\s+\d+\s*$/u, ''))
  seen.add(name)
  semanticKeys.add(semanticKey(word))
  numericBases.set(base, (numericBases.get(base) ?? false) || numbered)
  if (name.length >= 6) {
    const prefix = name.slice(0, 4)
    prefixGroups.set(prefix, [...(prefixGroups.get(prefix) ?? []), name])
  }
}

existingWords.forEach(reserve)
const result: ImportedCard[] = []
const partial: ProvidedCard[] = []
for (const card of source) {
  const within = new Set<string>()
  const withinWords: string[] = []
  const intact = card.items.every((word) => {
    const key = canonicalGameContentName(word)
    const base = canonicalGameContentName(word.replace(/\s+\d+\s*$/u, ''))
    if (within.has(key) || conflicts(word) || withinWords.some((other) => {
      const otherName = canonicalGameContentName(other)
      const otherBase = canonicalGameContentName(other.replace(/\s+\d+\s*$/u, ''))
      return semanticKey(other) === semanticKey(word)
        || (base === otherBase && (/\s+\d+\s*$/u.test(word) || /\s+\d+\s*$/u.test(other)))
        || (key.length >= 6 && key.slice(0, 4) === otherName.slice(0, 4) && distanceAtMostTwo(key, otherName))
    })) return false
    within.add(key)
    withinWords.push(word)
    return true
  })
  if (!intact || result.length >= wanted) {
    partial.push(card)
    continue
  }
  card.items.forEach(reserve)
  result.push({ id: `maxaka-imported-${card.id.toLowerCase()}`, items: card.items, sourceIds: [card.id] })
}

const leftovers: Array<{ word: string; sourceId: string }> = []
for (const card of partial) {
  for (const word of card.items) {
    if (conflicts(word)) continue
    reserve(word)
    leftovers.push({ word, sourceId: card.id })
  }
}
const intactCount = result.length
for (let offset = 0; result.length < wanted && offset + 5 <= leftovers.length; offset += 5) {
  const group = leftovers.slice(offset, offset + 5)
  result.push({ id: `maxaka-imported-rearranged-${String(result.length - intactCount + 1).padStart(4, '0')}`, items: group.map(({ word }) => word), sourceIds: [...new Set(group.map(({ sourceId }) => sourceId))] })
}
if (result.length !== wanted) throw new Error(`Só foi possível preparar ${result.length} das ${wanted} cartas necessárias.`)
await writeFile(outputPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8')
console.log(JSON.stringify({ existingCards: baseCards.length, importedCards: result.length, intactCards: intactCount, rearrangedCards: result.length - intactCount, leftoverUnusedItems: leftovers.length - (result.length - intactCount) * 5 }, null, 2))
