import type { ChaosAchievementId } from './chaos.ts'

export const LOCAL_CHAOS_ACHIEVEMENT_KEY = 'maxaka:chaos-achievements:v1'
const achievementIds: readonly ChaosAchievementId[] = [
  'perfect-card',
  'lightning',
  'chaos-master',
  'mime-master',
  'strategist',
  'duelist',
  'guardian',
  'versatile',
  'champion',
]
const validAchievementIds = new Set<string>(achievementIds)

function isChaosAchievementId(value: unknown): value is ChaosAchievementId {
  return typeof value === 'string' && validAchievementIds.has(value)
}

export interface ChaosAchievementStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function readLocalChaosAchievements(storage: ChaosAchievementStorage): ChaosAchievementId[] {
  const saved = storage.getItem(LOCAL_CHAOS_ACHIEVEMENT_KEY)
  if (saved === null) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(saved)
  } catch {
    throw new Error('O histórico local de conquistas está inválido.')
  }
  if (!Array.isArray(parsed)) throw new Error('O histórico local de conquistas está inválido.')
  const achievements: ChaosAchievementId[] = []
  for (const id of parsed) {
    if (!isChaosAchievementId(id)) throw new Error('O histórico local de conquistas está inválido.')
    achievements.push(id)
  }
  return [...new Set(achievements)]
}

export function recordLocalChaosAchievements(
  storage: ChaosAchievementStorage,
  achievements: readonly ChaosAchievementId[],
): ChaosAchievementId[] {
  const history = new Set(readLocalChaosAchievements(storage))
  for (const achievement of achievements) history.add(achievement)
  const saved = [...history]
  storage.setItem(LOCAL_CHAOS_ACHIEVEMENT_KEY, JSON.stringify(saved))
  return saved
}
