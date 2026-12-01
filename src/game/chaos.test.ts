import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { availableChaosChallenges, chaosBoardTiles, chaosChallenges } from './chaos.ts'
import { auditChaosEnrichment, chaosHintForCardItem, findBalancedDuelCards, forbiddenWordsForCardItem, isChaosCardApproved, type ChaosEnrichment } from './chaos-enrichment.ts'
import { localCards } from './catalog.ts'

describe('Preparação do modo Caos', () => {
  it('distribui mais acontecimentos nas intensidades maiores e mantém a meta livre', () => {
    const light = chaosBoardTiles(31, 'leve')
    const normal = chaosBoardTiles(31, 'normal')
    const extreme = chaosBoardTiles(31, 'extremo')
    assert.ok(light.size < normal.size && normal.size < extreme.size)
    for (const tiles of [light, normal, extreme]) {
      assert.equal(tiles.has(0), false)
      assert.equal(tiles.has(31), false)
      assert.ok([...tiles.keys()].every((position) => position > 0 && position < 31))
      assert.ok([...tiles.values()].includes('duel'))
      assert.ok([...tiles.values()].includes('shield'))
    }
    assert.ok([...extreme.values()].includes('wheel'))
  })

  it('permite mímica sem vídeo e continua a filtrar sons e palavras não validadas', () => {
    const enabled = chaosChallenges.map(({ id }) => id)
    const available = availableChaosChallenges({ enabled, audioCommunication: true, validatedForbiddenWords: false })
    assert.ok(available.some(({ id }) => id === 'sounds'))
    assert.ok(available.some(({ id }) => id === 'mime'))
    assert.ok(!available.some(({ id }) => id === 'forbidden'))
    const offline = availableChaosChallenges({ enabled, audioCommunication: true, validatedForbiddenWords: true })
    assert.equal(offline.length, chaosChallenges.length)
    assert.equal(availableChaosChallenges({ enabled: [], audioCommunication: true, validatedForbiddenWords: true }).length, 0)
  })

  it('preserva pendentes e só admite carta com cinco revisões humanas válidas', () => {
    const report = auditChaosEnrichment(localCards)
    assert.equal(report.total, 5000)
    assert.equal(report.approved, 0)
    assert.equal(report.pending, 5000)
    assert.deepEqual(report.errors, [])
    const card = localCards[0]!
    assert.equal(isChaosCardApproved(card), false)
    const reviewed: ChaosEnrichment[] = card.items.map((item) => ({
      id: item.id, difficulty: 'medio', forbidden: ['um', 'dois', 'três', 'quatro', 'cinco'],
      status: 'aprovado', reviewer: 'Revisor de teste', reviewedAt: '2026-12-01',
    }))
    assert.equal(isChaosCardApproved(card, reviewed), true)
    assert.deepEqual(forbiddenWordsForCardItem(card, 0, reviewed), ['um', 'dois', 'três', 'quatro', 'cinco'])
    assert.equal(forbiddenWordsForCardItem(card, -1, reviewed), null)
    reviewed[0]!.forbidden[1] = 'UM!'
    assert.equal(isChaosCardApproved(card, reviewed), false)
    assert.equal(forbiddenWordsForCardItem(card, 0, reviewed), null)
    assert.ok(auditChaosEnrichment([card], reviewed).errors.length > 0)
  })

  it('mantém o emparelhamento opcional de cartas equilibradas limitado a dados revistos', () => {
    const cards = localCards.slice(0, 3)
    assert.equal(findBalancedDuelCards(cards), null)
    const distributions = [['facil', 'facil', 'medio', 'dificil', 'dificil'], ['medio', 'medio', 'medio', 'medio', 'medio'], ['facil', 'facil', 'medio', 'dificil', 'dificil']] as const
    const rows: ChaosEnrichment[] = cards.flatMap((card, cardIndex) => card.items.map((item, itemIndex) => ({
      id: item.id, difficulty: distributions[cardIndex]![itemIndex]!, forbidden: ['um', 'dois', 'três', 'quatro', 'cinco'],
      status: 'aprovado', reviewer: 'Revisor de teste', reviewedAt: '2026-12-01',
    })))
    const pair = findBalancedDuelCards(cards, rows)
    assert.equal(pair?.sameDistribution, true)
    assert.deepEqual([pair?.first.id, pair?.second.id], [cards[0]!.id, cards[2]!.id])
    const fallback = findBalancedDuelCards(cards, rows, new Set([cards[2]!.id]))
    assert.equal(fallback?.sameDistribution, false)
    assert.equal(fallback?.score, 10)
  })

  it('não aprova metadados de itens sem pista revista', () => {
    const card = localCards.find((entry) => entry.items.some((item) => !item.hint))!
    const rows: ChaosEnrichment[] = card.items.map((item) => ({ id: item.id, difficulty: 'medio', forbidden: ['um', 'dois', 'três', 'quatro', 'cinco'], status: 'aprovado', reviewer: 'Revisor de teste', reviewedAt: '2026-12-01' }))
    assert.equal(isChaosCardApproved(card, rows), false)
    const withHints = rows.map((row) => ({ ...row, hint: 'Pista usada apenas no teste.' }))
    assert.equal(isChaosCardApproved(card, withHints), true)
    const missingHintIndex = card.items.findIndex((item) => !item.hint)
    assert.equal(chaosHintForCardItem(card, missingHintIndex, withHints), 'Pista usada apenas no teste.')
    assert.equal(chaosHintForCardItem(card, missingHintIndex, withHints.map((row) => ({ ...row, status: 'pendente' }))), null)
    assert.equal(chaosHintForCardItem(card, -1, withHints), null)
  })
})
