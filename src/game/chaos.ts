/** Definições partilhadas; o modo só deve ser disponibilizado após a integração completa. */
export type ChaosIntensity = 'leve' | 'normal' | 'extremo'
export type ChaosChallengeId = 'lightning' | 'mime' | 'one-word' | 'double' | 'switch' | 'forbidden' | 'all-or-nothing' | 'duel' | 'extra-time' | 'mystery' | 'sounds' | 'memory'
export type ChaosTileId = 'lightning' | 'mime' | 'gift' | 'duel' | 'clock' | 'mystery' | 'star' | 'shield' | 'wheel'
export type ChaosPowerId = 'freeze' | 'multiplier' | 'extra-time' | 'new-card' | 'lifeline'
export type ChaosAchievementId = 'perfect-card' | 'lightning' | 'chaos-master' | 'mime-master' | 'strategist'
export const chaosAchievementNames: Record<ChaosAchievementId, string> = {
  'perfect-card': 'Carta perfeita',
  lightning: 'Relâmpago',
  'chaos-master': 'Mestre do Caos',
  'mime-master': 'Rei da mímica',
  strategist: 'Estratega',
}
export const playableChaosChallenges = ['lightning', 'double', 'all-or-nothing', 'extra-time', 'one-word', 'sounds', 'mime', 'mystery', 'switch', 'memory', 'forbidden'] as const
export const CHAOS_SPIN_MS = 2200

export const chaosChallenges: ReadonlyArray<{ id: ChaosChallengeId; name: string; description: string }> = [
  { id: 'lightning', name: 'Relâmpago', description: 'A ronda dura 15 segundos.' },
  { id: 'mime', name: 'Só mímica', description: 'Explica apenas por gestos.' },
  { id: 'one-word', name: 'Uma palavra', description: 'Usa apenas uma palavra como pista para cada conteúdo.' },
  { id: 'double', name: 'Pontos a dobrar', description: 'Cada acerto vale dois pontos nesta ronda.' },
  { id: 'switch', name: 'Troca de papéis', description: 'Outro membro da equipa dá as pistas.' },
  { id: 'forbidden', name: 'Palavra proibida', description: 'Não uses as palavras proibidas preparadas para a carta.' },
  { id: 'all-or-nothing', name: 'Tudo ou nada', description: 'Acerta os cinco conteúdos para ganhar três pontos extra.' },
  { id: 'duel', name: 'Duelo', description: 'Duas equipas disputam cartas diferentes no mesmo tempo.' },
  { id: 'extra-time', name: 'Tempo extra', description: 'A ronda dura 45 segundos.' },
  { id: 'mystery', name: 'Carta misteriosa', description: 'A carta só é revelada quando a ronda começar.' },
  { id: 'sounds', name: 'Só sons', description: 'Comunica por sons, sem pronunciar palavras.' },
  { id: 'memory', name: 'Memória', description: 'Memoriza os conteúdos durante oito segundos antes da ronda.' },
]

const tileSequence: readonly ChaosTileId[] = ['lightning', 'mime', 'gift', 'duel', 'clock', 'mystery', 'star', 'shield', 'wheel']
const tileSpacing: Record<ChaosIntensity, number> = { leve: 6, normal: 4, extremo: 3 }

/** A casa inicial e a meta mantêm-se livres de efeitos. */
export function chaosBoardTiles(boardLength: number, intensity: ChaosIntensity): Map<number, ChaosTileId> {
  const result = new Map<number, ChaosTileId>()
  if (!Number.isInteger(boardLength) || boardLength < 2) return result
  const spacing = tileSpacing[intensity]
  const count = Math.floor((boardLength - 1) / spacing)
  for (let position = spacing, index = 0; position < boardLength; position += spacing, index += 1) {
    const tile = tileSequence[index % tileSequence.length]!
    // Enquanto o duelo não estiver disponível, garante uma roleta também nos percursos mais curtos.
    result.set(position, tile === 'duel' && count < tileSequence.length ? 'wheel' : tile)
  }
  return result
}

export function availableChaosChallenges(options: {
  enabled: readonly ChaosChallengeId[]
  visualCommunication: boolean
  audioCommunication: boolean
  validatedForbiddenWords: boolean
}): typeof chaosChallenges {
  return chaosChallenges.filter(({ id }) => options.enabled.includes(id)
    && (id !== 'mime' || options.visualCommunication)
    && (id !== 'sounds' || options.audioCommunication)
    && (id !== 'forbidden' || options.validatedForbiddenWords))
}
