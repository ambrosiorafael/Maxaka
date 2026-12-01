import batch001 from './chaos-enrichment-batch-001.json' with { type: 'json' }
import batch002 from './chaos-enrichment-batch-002.json' with { type: 'json' }
import { normalizeGameContentName } from './contentIdentity.ts'
import type { GameCard } from './catalog.ts'

export type ChaosEnrichment = {
  id: string
  difficulty: 'facil' | 'medio' | 'dificil'
  forbidden: string[]
  hint?: string
  status: 'pendente' | 'aprovado' | 'rejeitado'
  reviewer?: string
  reviewedAt?: string
}

export const chaosEnrichment: readonly ChaosEnrichment[] = [...batch001, ...batch002] as ChaosEnrichment[]

/** Só registos estruturalmente válidos e com revisão humana explícita são utilizáveis. */
export function auditChaosEnrichment(cards: readonly GameCard[], rows: readonly ChaosEnrichment[] = chaosEnrichment) {
  const items = new Map(cards.flatMap((card) => card.items.map((item) => [item.id, item] as const)))
  const ids = new Set(items.keys())
  const seen = new Set<string>()
  const errors: string[] = []
  let approved = 0
  for (const row of rows) {
    const errorCountBefore = errors.length
    if (!ids.has(row.id)) errors.push(`${row.id}: não existe no catálogo`)
    if (seen.has(row.id)) errors.push(`${row.id}: registo repetido`)
    seen.add(row.id)
    if (!['facil', 'medio', 'dificil'].includes(row.difficulty)) errors.push(`${row.id}: dificuldade inválida`)
    const normalized = row.forbidden.map(normalizeGameContentName)
    const completeForbidden = normalized.length === 5 && normalized.every(Boolean) && new Set(normalized).size === 5
    if (!completeForbidden && (normalized.length > 0 || row.status === 'aprovado')) errors.push(`${row.id}: são necessárias cinco proibições distintas`)
    const item = items.get(row.id)
    if (item && normalized.includes(normalizeGameContentName(item.word))) errors.push(`${row.id}: a resposta não pode repetir-se na lista de proibições`)
    if (row.status !== 'pendente' && row.status !== 'aprovado' && row.status !== 'rejeitado') errors.push(`${row.id}: estado inválido`)
    if (row.status === 'aprovado') {
      if (!(row.hint?.trim() || items.get(row.id)?.hint.trim())) errors.push(`${row.id}: falta uma pista para o conteúdo`)
      const date = row.reviewedAt && /^\d{4}-\d{2}-\d{2}$/u.test(row.reviewedAt) ? new Date(`${row.reviewedAt}T00:00:00Z`) : null
      if (!row.reviewer?.trim() || !date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== row.reviewedAt) errors.push(`${row.id}: falta identificação e data válida da revisão`)
      if (errors.length === errorCountBefore) approved += 1
    }
  }
  return { total: ids.size, classified: rows.length, forbidden: rows.reduce((sum, row) => sum + row.forbidden.length, 0), approved, pending: ids.size - approved, errors }
}

/** Uma carta só é elegível se todos os seus cinco itens tiverem revisão humana válida. */
export function isChaosCardApproved(card: GameCard, rows: readonly ChaosEnrichment[] = chaosEnrichment): boolean {
  const audit = auditChaosEnrichment([card], rows.filter((row) => card.items.some((item) => item.id === row.id)))
  return card.items.length === 5 && audit.errors.length === 0 && audit.approved === 5
}

export function forbiddenWordsForCardItem(card: GameCard, index: number, rows: readonly ChaosEnrichment[] = chaosEnrichment): string[] | null {
  if (!Number.isInteger(index) || index < 0 || index >= card.items.length || !isChaosCardApproved(card, rows)) return null
  const row = rows.find((entry) => entry.id === card.items[index]?.id)
  return row ? [...row.forbidden] : null
}

/** Pistas originais continuam disponíveis; pistas novas exigem revisão da carta completa. */
export function chaosHintForCardItem(card: GameCard, index: number, rows: readonly ChaosEnrichment[] = chaosEnrichment): string | null {
  if (!Number.isInteger(index) || index < 0 || index >= card.items.length) return null
  const item = card.items[index]!
  const reviewedHint = isChaosCardApproved(card, rows) ? rows.find((entry) => entry.id === item.id)?.hint?.trim() : undefined
  return reviewedHint || item.hint.trim() || null
}

/** Escolhe cartas distintas revistas, privilegiando a mesma distribuição e depois a mesma soma. */
export function findBalancedDuelCards(cards: readonly GameCard[], rows: readonly ChaosEnrichment[] = chaosEnrichment, excluded: ReadonlySet<string> = new Set()): { first: GameCard; second: GameCard; score: number; sameDistribution: boolean } | null {
  const byId = new Map(rows.map((row) => [row.id, row]))
  const eligible = cards.filter((card) => !excluded.has(card.id) && isChaosCardApproved(card, rows)).map((card) => {
    const distribution = { facil: 0, medio: 0, dificil: 0 }
    for (const item of card.items) distribution[byId.get(item.id)!.difficulty] += 1
    return { card, distribution, score: distribution.facil + distribution.medio * 2 + distribution.dificil * 3 }
  })
  let fallback: { first: GameCard; second: GameCard; score: number; sameDistribution: boolean } | null = null
  for (let first = 0; first < eligible.length; first += 1) {
    for (let second = first + 1; second < eligible.length; second += 1) {
      const a = eligible[first]!
      const b = eligible[second]!
      if (a.card.id === b.card.id || a.score !== b.score || a.card.items.some((item) => b.card.items.some((other) => other.id === item.id))) continue
      const sameDistribution = a.distribution.facil === b.distribution.facil && a.distribution.medio === b.distribution.medio && a.distribution.dificil === b.distribution.dificil
      const pair = { first: a.card, second: b.card, score: a.score, sameDistribution }
      if (sameDistribution) return pair
      fallback ??= pair
    }
  }
  return fallback
}
