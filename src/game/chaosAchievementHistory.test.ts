import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readLocalChaosAchievements, recordLocalChaosAchievements } from './chaosAchievementHistory.ts'

class MemoryStorage {
  private readonly values = new Map<string, string>()

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
}

test('stores unique anonymous Chaos achievements on the device', () => {
  const storage = new MemoryStorage()

  assert.deepEqual(recordLocalChaosAchievements(storage, ['duelist', 'guardian']), ['duelist', 'guardian'])
  assert.deepEqual(recordLocalChaosAchievements(storage, ['duelist', 'champion']), ['duelist', 'guardian', 'champion'])
  assert.deepEqual(readLocalChaosAchievements(storage), ['duelist', 'guardian', 'champion'])
})

test('reports invalid local achievement history instead of silently replacing it', () => {
  const storage = new MemoryStorage()
  storage.setItem('maxaka:chaos-achievements:v1', '["unknown"]')

  assert.throws(() => readLocalChaosAchievements(storage), /histórico local de conquistas está inválido/u)
})
