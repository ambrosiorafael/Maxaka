import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { auditCatalog, getCardPoolSizes, getContentItemCount, localCards, validateCatalog } from './catalog.ts'
import { gameCategories } from './categories.ts'

describe('MAXAKA card catalog', () => {
  it(`contains ${localCards.length.toLocaleString('pt-BR')} cards with globally unique terms`, () => {
    assert.equal(new Set(localCards.map((card) => card.id)).size, localCards.length)
    assert.equal(localCards.length, 1000)
    assert.equal(getContentItemCount(), 5000)
    assert.equal(getCardPoolSizes().length, 17)
    assert.deepEqual(getCardPoolSizes().slice(0, 5), [25, 25, 25, 25, 25])
    assert.ok(getCardPoolSizes().slice(5).every((size) => size >= 10))
    assert.ok(new Set(localCards.flatMap((card) => card.items.map((item) => item.category))).size >= 17)
    assert.ok(localCards.some((card) => card.items.some((item) => item.category === 'Família e convivência')))

    const normalizedWords = new Set<string>()
    const actualCategories = new Set<string>()
    const combinations = new Set<string>()
    for (const card of localCards) {
      assert.equal(card.items.length, 5)
      assert.equal(new Set(card.items.map((item) => item.id)).size, 5)
      assert.ok(card.items.every((item) => item.category === 'Conhecimentos gerais') || new Set(card.items.map((item) => item.category)).size === 5)
      const combination = card.items.map((item) => item.id).sort().join('|')
      assert.equal(combinations.has(combination), false)
      combinations.add(combination)
      for (const item of card.items) {
        actualCategories.add(item.category)
        assert.ok(item.id && item.word.trim() && (item.category === 'Conhecimentos gerais' || item.hint.trim()))
        assert.doesNotMatch(item.hint, /Elemento suplementar/u)
        assert.doesNotMatch(item.hint, /Pista indisponível/u)
        const normalizedWord = item.word.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-PT').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ')
        assert.equal(normalizedWords.has(normalizedWord), false, `Repeated term: ${item.word}`)
        normalizedWords.add(normalizedWord)
      }
    }
    assert.equal(normalizedWords.size, getContentItemCount())
    assert.equal(combinations.size, localCards.length)
    assert.deepEqual([...gameCategories, 'Conhecimentos gerais'].sort(), [...actualCategories].sort())
  })

  it('includes simple everyday words with short clues', () => {
    const items = localCards.flatMap((card) => card.items)
    for (const word of ['Terra', 'Carro', 'Casa', 'Macaco', 'Água', 'Sol', 'Lua', 'Gato', 'Cão']) {
      assert.ok(items.some((item) => item.word === word), `Missing everyday word: ${word}`)
    }
    for (const item of items.filter(({ word }) => ['Terra', 'Carro', 'Casa', 'Macaco'].includes(word))) {
      assert.ok(item.hint.length <= 60)
    }
  })

  it('accepts provided cards without hints while keeping hints mandatory for categorised cards', () => {
    const provided = localCards.find((card) => card.id.startsWith('maxaka-imported-'))!
    assert.ok(provided)
    assert.ok(provided.items.every((item) => item.category === 'Conhecimentos gerais' && item.hint === ''))
    assert.doesNotThrow(() => validateCatalog([provided]))

    const original = localCards.find((card) => card.items.some((item) => item.category !== 'Conhecimentos gerais'))!
    const missingHint = {
      ...original,
      items: original.items.map((item, index) => index === 0 ? { ...item, hint: '' } : item) as typeof original.items,
    }
    assert.throws(() => validateCatalog([missingHint]), /pista vazia/i)
  })

  it('includes the requested familiar topics and excludes obscure imported names', () => {
    const items = localCards.flatMap((card) => card.items)
    const words = new Set(items.map((item) => item.word))
    for (const word of [
      'Província de Gaza',
      'Província de Niassa',
      'Oceano Pacífico',
      'Zimbabwe',
      'Jesus',
      'Bíblia',
      'Mucapata',
      'Capulana',
      'Médico',
    ]) {
      assert.ok(words.has(word), `Missing requested content: ${word}`)
    }
    for (const word of [
      'Gourav Choudhury',
      'Yukio Shimomura',
      'Cranae manokwari',
      'Don Devlin',
      '70.80 Ritorno Al Futuro',
    ]) {
      assert.equal(words.has(word), false, `Unexpected obscure content: ${word}`)
    }
  })

  it('reports the curated catalogue totals without external entity imports', () => {
    const report = auditCatalog()
    assert.equal(report.totalCards, 1000)
    assert.equal(report.totalTermOccurrences, 5000)
    assert.equal(report.uniqueTerms, 5000)
    assert.equal(report.referencedTerms, 56)
    assert.equal(report.sourcedTerms, 0)
    assert.equal(report.duplicateTerms, 0)
    assert.equal(report.duplicateTermOccurrences, 0)
    assert.equal(report.incompleteCards, 0)
    assert.equal(report.invalidCards, 0)
    assert.equal(Object.values(report.cardsByCategory).reduce((total, count) => total + count, 0), 5000)
    assert.equal(report.cardsByCardType['Conhecimentos gerais'], 1000)
    assert.match(report.sources.join(' '), /Bíblia/u)
    assert.doesNotMatch(report.sources.join(' '), /Wikidata/u)
    const sourcedCategoryCounts = Object.values(report.sourcedTermsByCategory)
    assert.equal(sourcedCategoryCounts.length, 0)
  })

  it('rejects normalized duplicate terms across cards', () => {
    assert.doesNotThrow(() => validateCatalog())

    const first = localCards[0]!
    const duplicateSource = first.items[0]!
    const normalizedDuplicate = {
      ...first,
      id: 'normalized-duplicate',
      items: first.items.map((item, index) => index === 0
        ? { ...duplicateSource, id: 'item-variant', word: `  ${duplicateSource.word.toUpperCase().replace(/\s+/gu, '---')}! ` }
        : item) as typeof first.items,
    }
    assert.throws(() => validateCatalog([first, normalizedDuplicate]), /termo duplicado/i)

    const report = auditCatalog([first, normalizedDuplicate])
    assert.equal(report.duplicateTerms, 5)
    assert.equal(report.invalidCards, 2)
  })

  it('rejects reviewed spelling and name variants across cards', () => {
    const items = localCards.flatMap((card) => card.items)
    for (const [canonical, variant] of [
      ['Maputo', 'Cidade de Maputo'],
      ['Ator', 'Actor'],
      ['Eletricista', 'Electricista'],
      ['Xima', 'Chima'],
      ['Zambeze', 'Rio Zambeze'],
      ['Carro', 'Automóvel'],
      ['Telemóvel', 'Smartphone'],
      ['Mochila', 'Mochila escolar'],
      ['Ciclone', 'Ciclone tropical'],
      ['Parque Nacional da Gorongosa', 'Gorongosa'],
      ['Cudo', 'Kudu'],
      ['Suricato', 'Suricata'],
      ['Mbira', 'Sansi'],
      ['Parque Nacional de Banhine', 'Parque Nacional do Banhine'],
      ['Mangal', 'Mangue'],
      ['Maláui', 'Malawi'],
      ['Protetor solar', 'Protector solar'],
      ['Chamuça', 'Chamussa'],
    ]) {
      const item = items.find((candidate) => candidate.word === canonical)
      assert.ok(item, `Missing canonical item: ${canonical}`)
      const originalCard = localCards.find((card) => card.items.includes(item))!
      const variantCard = {
        ...originalCard,
        id: `variant-${item.id}`,
        items: originalCard.items.map((entry) => entry === item ? { ...entry, word: variant } : entry) as typeof originalCard.items,
      }
      assert.throws(() => validateCatalog([originalCard, variantCard]), /termo duplicado/i)
    }
  })

  it('rejects artificial numeric variants across cards', () => {
    const first = localCards[0]!
    const base = first.items[0]!
    const variant = {
      ...localCards[1]!,
      id: 'numeric-variant',
      items: localCards[1]!.items.map((item, index) => index === 0
        ? { ...item, word: `${base.word} 2`, id: 'item-test-2' }
        : item) as typeof first.items,
    }
    assert.throws(() => validateCatalog([first, variant]), /variante numérica duplicada/i)
    assert.equal(auditCatalog([first, variant]).invalidCards, 2)
  })

  it('requires valid HTTPS references for the reviewed source block', () => {
    const reviewed = localCards.filter((card) => card.id.startsWith('maxaka-verified-'))
    assert.equal(reviewed.length, 11)
    for (const item of reviewed.flatMap((card) => card.items)) {
      assert.ok(item.reference)
      assert.equal(new URL(item.reference).protocol, 'https:')
    }
    const first = reviewed[0]!
    const invalid = {
      ...first,
      items: first.items.map((item, index) => index === 0 ? { ...item, reference: 'not-a-url' } : item) as typeof first.items,
    }
    assert.throws(() => validateCatalog([invalid]), /referência inválida/i)
  })
})
