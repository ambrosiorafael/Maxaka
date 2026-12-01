import assert from 'node:assert/strict'
import test from 'node:test'
import { rankTeams } from './ranking.ts'

test('ranks the official winner first, preserves real scores and displays ties', () => {
  const teams = [
    { id: 1, name: 'Equipa 1', color: 'orange', position: 12, correctAnswers: 12, completedCards: 2 },
    { id: 2, name: 'Equipa 2', color: 'blue', position: 8, correctAnswers: 8, completedCards: 1 },
    { id: 3, name: 'Equipa 3', color: 'green', position: 8, correctAnswers: 8, completedCards: 0 },
    { id: 4, name: 'Equipa 4', color: 'pink', position: 4, correctAnswers: 4, completedCards: 0 },
  ]
  const ranked = rankTeams(teams, 1)
  assert.deepEqual(ranked.map(({ rank }) => rank), [1, 2, 2, 4])
  assert.equal(ranked[0]?.isWinner, true)
  assert.deepEqual(rankTeams(teams.slice(0, 2), 2).map(({ id, rank, position }) => [id, rank, position]), [[2, 1, 8], [1, 2, 12]])
})
