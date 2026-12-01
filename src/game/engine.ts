import type { GameCard } from './catalog.ts'
import { chaosAchievementNames, chaosBoardTiles, playableChaosChallenges, type ChaosAchievementId, type ChaosChallengeId, type ChaosIntensity, type ChaosPowerId } from './chaos.ts'
import { chaosEnrichment, chaosHintForCardItem, isChaosCardApproved, type ChaosEnrichment } from './chaos-enrichment.ts'

export type MatchMember = {
  id: string
  name: string
  avatar: string
}

export type MatchTeam = {
  id: number
  name: string
  color: string
  members: MatchMember[]
  position: number
  correctAnswers: number
  completedCards: number
  bonusPoints?: number
  perfectCards?: number
  powersUsed?: number
  challengesCompleted?: number
  mimePerfectCards?: number
  duelsPlayed?: number
  duelsWon?: number
  shieldsUsed?: number
}

export type ClueRole = 'human-gives'
export type ItemResult = 'pending' | 'correct' | 'skipped'

export type ActiveTurn = {
  teamId: number
  role: ClueRole
  card: GameCard
  itemIndex: number
  results: ItemResult[]
}

export type ChaosDuel = {
  teamIds: [number, number]
  opponentCard: GameCard
  opponentResults: ItemResult[]
  opponentItemIndex: number
}

export type MatchState = {
  status: 'playing' | 'finished'
  endReason: 'winner' | 'cards-exhausted' | null
  turnStatus: 'waiting' | 'active'
  teams: MatchTeam[]
  deck: GameCard[]
  nextCardIndex: number
  currentTeamIndex: number
  teamTurnsPlayed: Record<number, number>
  secondsLeft: number
  turn: ActiveTurn | null
  winnerTeamId: number | null
  boardLength: number
  chaos?: {
    intensity: ChaosIntensity
    phase: 'ready' | 'instructions' | 'memory' | 'active'
    challenge: ChaosChallengeId | null
    inventory: Record<number, ChaosPowerId[]>
    activePower: ChaosPowerId | null
    powerUsed: boolean
    frozenSeconds: number
    clockLimit: number
    revealAt?: number
    availableChallenges: ChaosChallengeId[]
    memorySeconds: number
    hintItemIndex: number | null
    pendingWheels: Record<number, number>
    pendingChallenges: Record<number, ChaosChallengeId[]>
    achievements: Record<number, ChaosAchievementId[]>
    completedChallenges: Record<number, ChaosChallengeId[]>
    shields: Record<number, number>
    duel?: ChaosDuel
    lastEvent?: { id: number; teamId: number; label: string }
  }
}

export const TURN_SECONDS = 30
export const DEFAULT_BOARD_LENGTH = 31

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1))
    ;[result[index], result[other]] = [result[other], result[index]]
  }
  return result
}

function makeTurn(state: MatchState, teamIndex: number, nextCardIndex: number): ActiveTurn {
  const team = state.teams[teamIndex]
  return {
    teamId: team.id,
    role: 'human-gives',
    card: state.deck[nextCardIndex],
    itemIndex: 0,
    results: Array.from({ length: 5 }, () => 'pending'),
  }
}

export function startMatch(
  teams: readonly Omit<MatchTeam, 'position' | 'correctAnswers' | 'completedCards'>[],
  cards: readonly GameCard[],
  options: {
    random?: () => number
    boardLength?: number
    usedContentIds?: ReadonlySet<string>
    chaos?: { intensity: ChaosIntensity; availableChallenges?: readonly ChaosChallengeId[] }
  } = {},
): MatchState {
  const random = options.random ?? Math.random
  if (teams.length < 2) throw new Error('A partida precisa de pelo menos duas equipas.')
  if (cards.length === 0) throw new Error('Não existem cartas para iniciar a partida.')
  if (teams.some((team) => team.members.length < 2 || team.members.length > 6)) {
    throw new Error('Cada equipa precisa de ter entre 2 e 6 jogadores.')
  }
  if (teams.some((team) => team.members.length === 0)) throw new Error('Todas as equipas precisam de participantes.')

  const shuffledCards = shuffled(cards, random)
  const buildDisjointDeck = (previouslyUsedContentIds: ReadonlySet<string>): GameCard[] => {
    const usedContentIds = new Set(previouslyUsedContentIds)
    return shuffledCards.filter((card) => {
      if (card.items.some((item) => usedContentIds.has(item.id))) return false
      for (const item of card.items) usedContentIds.add(item.id)
      return true
    })
  }
  const uniqueDeck = buildDisjointDeck(new Set(options.usedContentIds))
  if (uniqueDeck.length === 0) throw new Error('Não existem conteúdos inéditos suficientes para criar outra partida.')
  const deck = uniqueDeck
  const currentTeamIndex = Math.min(teams.length - 1, Math.floor(random() * teams.length))
  const state: MatchState = {
    status: 'playing',
    endReason: null,
    turnStatus: 'waiting',
    teams: teams.map((team) => ({ ...team, members: [...team.members], position: 0, correctAnswers: 0, completedCards: 0, ...(options.chaos ? { bonusPoints: 0, perfectCards: 0, powersUsed: 0, challengesCompleted: 0, mimePerfectCards: 0, duelsPlayed: 0, duelsWon: 0, shieldsUsed: 0 } : {}) })),
    deck,
    nextCardIndex: 1,
    currentTeamIndex,
    teamTurnsPlayed: Object.fromEntries(teams.map((team) => [team.id, 0])),
    secondsLeft: TURN_SECONDS,
    turn: null,
    winnerTeamId: null,
    boardLength: options.boardLength ?? DEFAULT_BOARD_LENGTH,
    ...(options.chaos ? { chaos: { intensity: options.chaos.intensity, phase: 'ready' as const, challenge: null, availableChallenges: [...(options.chaos.availableChallenges ?? playableChaosChallenges)], memorySeconds: 0, hintItemIndex: null, pendingWheels: Object.fromEntries(teams.map((team) => [team.id, 0])), pendingChallenges: Object.fromEntries(teams.map((team) => [team.id, []])), achievements: Object.fromEntries(teams.map((team) => [team.id, []])), completedChallenges: Object.fromEntries(teams.map((team) => [team.id, []])), shields: Object.fromEntries(teams.map((team) => [team.id, 0])), inventory: Object.fromEntries(teams.map((team) => [team.id, []])), activePower: null, powerUsed: false, frozenSeconds: 0, clockLimit: TURN_SECONDS } } : {}),
  }
  state.turn = makeTurn(state, currentTeamIndex, 0)
  return state
}

export function startCurrentTurn(state: MatchState): MatchState {
  if (state.status !== 'playing' || !state.turn || state.turnStatus !== 'waiting') return state
  if (state.chaos?.phase === 'instructions' || state.chaos?.phase === 'memory') return state
  if (state.chaos && (state.chaos.pendingWheels[state.turn.teamId] ?? 0) > 0) return state
  if (state.chaos && (state.chaos.pendingChallenges[state.turn.teamId]?.length ?? 0) > 0) return state
  const challenge = state.chaos?.challenge
  const seconds = challenge === 'lightning' ? 15 : challenge === 'extra-time' ? 45 : TURN_SECONDS
  return { ...state, turnStatus: 'active', secondsLeft: seconds,
    ...(state.chaos ? { chaos: { ...state.chaos, phase: 'active' as const, clockLimit: seconds } } : {}) }
}

/** Só um desafio validado pela autoridade da partida pode ser preparado antes da ronda. */
export function prepareChaosChallenge(state: MatchState, challenge: ChaosChallengeId, reviewed: readonly ChaosEnrichment[] = chaosEnrichment): MatchState {
  if (!state.chaos || state.chaos.phase !== 'ready' || state.status !== 'playing' || state.turnStatus !== 'waiting') return state
  if (!(playableChaosChallenges as readonly ChaosChallengeId[]).includes(challenge) || !state.chaos.availableChallenges.includes(challenge)) return state
  if (challenge === 'duel' && state.teams.filter((team) => team.members.length > 0 && team.position < state.boardLength).length < 2) return state
  if (challenge === 'forbidden' && (!state.turn || !isChaosCardApproved(state.turn.card, reviewed))) return state
  return { ...state, chaos: { ...state.chaos, phase: 'instructions', challenge } }
}

export function beginChaosChallenge(state: MatchState): MatchState {
  if (!state.chaos || state.chaos.phase !== 'instructions' || state.turnStatus !== 'waiting') return state
  const teamId = state.turn?.teamId
  if (teamId === undefined) return state
  const queued = state.chaos.pendingChallenges[teamId] ?? []
  const direct = queued[0] === state.chaos.challenge
  const pendingChallenges = { ...state.chaos.pendingChallenges, [teamId]: direct ? queued.slice(1) : queued }
  const pendingWheels = { ...state.chaos.pendingWheels, [teamId]: Math.max(0, (state.chaos.pendingWheels[teamId] ?? 0) - (direct ? 0 : 1)) }
  if (state.chaos.challenge === 'duel') {
    const activeTeams = state.teams.filter((team) => team.members.length > 0 && team.position < state.boardLength)
    const initiatorIndex = activeTeams.findIndex((team) => team.id === teamId)
    const opponent = activeTeams[(initiatorIndex + 1) % activeTeams.length]
    const opponentCard = state.deck[state.nextCardIndex]
    if (!opponent || opponent.id === teamId || !opponentCard) {
      return endMatchForCardExhaustion({ ...state, chaos: { ...state.chaos, pendingChallenges, pendingWheels } })
    }
    return {
      ...state,
      turnStatus: 'active',
      nextCardIndex: state.nextCardIndex + 1,
      secondsLeft: TURN_SECONDS,
      chaos: {
        ...state.chaos,
        pendingChallenges,
        pendingWheels,
        phase: 'active',
        duel: {
          teamIds: [teamId, opponent.id],
          opponentCard,
          opponentResults: Array.from({ length: 5 }, () => 'pending'),
          opponentItemIndex: 0,
        },
        clockLimit: TURN_SECONDS,
        memorySeconds: 0,
      },
    }
  }
  if (state.chaos.challenge === 'memory') return { ...state, chaos: { ...state.chaos, pendingChallenges, pendingWheels, phase: 'memory', memorySeconds: 8 } }
  return startPreparedChaosTurn({ ...state, chaos: { ...state.chaos, pendingChallenges, pendingWheels, phase: 'ready' } })
}

function startPreparedChaosTurn(state: MatchState): MatchState {
  if (!state.chaos || !state.turn) return state
  const teamId = state.turn.teamId
  // Só uma roleta pode ser cumprida em cada ronda; as restantes ficam pendentes.
  const pendingWheels = state.chaos.pendingWheels
  const pendingChallenges = state.chaos.pendingChallenges
  const started = startCurrentTurn({ ...state, chaos: { ...state.chaos, pendingChallenges: { ...pendingChallenges, [teamId]: [] }, pendingWheels: { ...pendingWheels, [teamId]: 0 }, phase: 'ready' } })
  return started.chaos ? { ...started, chaos: { ...started.chaos, pendingChallenges, pendingWheels } } : started
}

export function awardChaosPower(state: MatchState, teamId: number, power: ChaosPowerId): MatchState {
  const chaos = state.chaos
  const inventory = chaos?.inventory[teamId]
  if (!chaos || state.status !== 'playing' || !inventory || inventory.length >= 3) return state
  return { ...state, chaos: { ...chaos, inventory: { ...chaos.inventory, [teamId]: [...inventory, power] } } }
}

/** A seleção e consumo são atómicos; a autoridade online chama esta função no servidor. */
export function activateChaosPower(state: MatchState, teamId: number, power: ChaosPowerId, replacement?: GameCard): MatchState {
  const chaos = state.chaos
  if (!chaos || state.status !== 'playing'
    || chaos.duel
    || state.turn?.teamId !== teamId || chaos.powerUsed || !chaos.inventory[teamId]?.includes(power)
    || (power === 'lifeline' && (!state.turn || !chaosHintForCardItem(state.turn.card, state.turn.itemIndex)))
    || (power === 'multiplier' && chaos.challenge === 'double')) return state
  const isReplacement = power === 'new-card'
  if (isReplacement ? state.turnStatus !== 'waiting' || chaos.phase !== 'ready' : state.turnStatus !== 'active' || chaos.phase !== 'active') return state
  const nextCard = replacement ?? state.deck[state.nextCardIndex]
  if (isReplacement && (!nextCard || state.deck.findIndex((card) => card.id === nextCard.id) < state.nextCardIndex)) return state
  const prepared = isReplacement ? replaceCurrentTurnCard(state, nextCard!) : state
  if (isReplacement && prepared === state) return state
  const inventory = [...chaos.inventory[teamId]!]
  inventory.splice(inventory.indexOf(power), 1)
  const usedCount = (prepared.teams.find((team) => team.id === teamId)?.powersUsed ?? 0) + 1
  const hasStrategist = chaos.achievements[teamId]?.includes('strategist') ?? false
  const unlockStrategist = usedCount >= 3 && !hasStrategist
  return {
    ...prepared,
    secondsLeft: prepared.secondsLeft + (power === 'extra-time' ? 10 : 0),
    teams: prepared.teams.map((team) => team.id === teamId ? { ...team, powersUsed: (team.powersUsed ?? 0) + 1 } : team),
    chaos: { ...chaos, inventory: { ...chaos.inventory, [teamId]: inventory }, powerUsed: true, activePower: power,
      ...(unlockStrategist ? { achievements: { ...chaos.achievements, [teamId]: [...(chaos.achievements[teamId] ?? []), 'strategist' as const] }, lastEvent: { id: (chaos.lastEvent?.id ?? 0) + 1, teamId, label: 'Conquista da partida: Estratega!' } } : {}),
      frozenSeconds: power === 'freeze' ? 5 : 0, hintItemIndex: power === 'lifeline' ? state.turn!.itemIndex : chaos.hintItemIndex, clockLimit: chaos.clockLimit + (power === 'extra-time' ? 10 : 0) },
  }
}

export function selectCurrentItem(state: MatchState, itemIndex: number): MatchState {
  if (
    state.status !== 'playing'
    || state.turnStatus !== 'active'
    || !state.turn
    || Boolean(state.chaos?.duel)
    || !Number.isInteger(itemIndex)
    || itemIndex < 0
    || itemIndex >= state.turn.results.length
    || state.turn.results[itemIndex] !== 'pending'
  ) return state
  return { ...state, turn: { ...state.turn, itemIndex } }
}

export function replaceCurrentTurnCard(state: MatchState, card: GameCard): MatchState {
  if (!state.turn || !state.deck.some((entry) => entry.id === card.id)) return state
  const currentIndex = state.deck.findIndex((entry) => entry.id === state.turn?.card.id)
  const replacementIndex = state.deck.findIndex((entry) => entry.id === card.id)
  if (currentIndex < 0 || replacementIndex < 0) return state
  const deck = [...state.deck]
  ;[deck[currentIndex], deck[replacementIndex]] = [deck[replacementIndex]!, deck[currentIndex]!]
  return {
    ...state,
    deck,
    nextCardIndex: Math.max(state.nextCardIndex, replacementIndex + 1),
    turn: { ...state.turn, card },
  }
}

export function endMatchForCardExhaustion(state: MatchState): MatchState {
  if (state.status !== 'playing') return state
  return {
    ...state,
    status: 'finished',
    endReason: 'cards-exhausted',
    turnStatus: 'waiting',
    secondsLeft: 0,
    turn: null,
    winnerTeamId: null,
  }
}

function advanceTurn(state: MatchState): MatchState {
  if (state.status !== 'playing' || !state.turn) return state
  const finishedTeamId = state.turn.teamId
  const finishedTeamIndex = state.currentTeamIndex
  let nextTeamIndex = (finishedTeamIndex + 1) % state.teams.length
  let attempts = 0

  while (attempts < state.teams.length) {
    const nextTeam = state.teams[nextTeamIndex]
    if (nextTeam && nextTeam.members.length > 0 && nextTeam.position < state.boardLength) break
    nextTeamIndex = (nextTeamIndex + 1) % state.teams.length
    attempts += 1
  }

  const teamTurnsPlayed = {
    ...state.teamTurnsPlayed,
    [finishedTeamId]: (state.teamTurnsPlayed[finishedTeamId] ?? 0) + 1,
  }

  if (state.nextCardIndex >= state.deck.length) {
    return endMatchForCardExhaustion({ ...state, teamTurnsPlayed })
  }

  const nextState: MatchState = {
    ...state,
    turnStatus: 'waiting',
    nextCardIndex: state.nextCardIndex + 1,
    currentTeamIndex: nextTeamIndex,
    teamTurnsPlayed,
    secondsLeft: TURN_SECONDS,
    turn: null,
    ...(state.chaos ? { chaos: { ...state.chaos, phase: state.chaos.pendingChallenges[state.teams[nextTeamIndex]!.id]?.length ? 'instructions' as const : 'ready' as const, challenge: state.chaos.pendingChallenges[state.teams[nextTeamIndex]!.id]?.[0] ?? null, revealAt: 0, memorySeconds: 0, hintItemIndex: null, activePower: null, powerUsed: false, frozenSeconds: 0, clockLimit: TURN_SECONDS } } : {}),
  }
  nextState.turn = makeTurn(nextState, nextTeamIndex, state.nextCardIndex)
  return nextState
}

function addMovement(state: MatchState, teamId: number, steps: number): MatchState {
  const teams = state.teams.map((team) =>
    team.id === teamId ? { ...team, position: team.position + steps } : team,
  )
  const winner = teams.find((team) => team.id === teamId && team.position >= state.boardLength)

  return {
    ...state,
    teams,
    status: winner ? 'finished' : state.status,
    endReason: winner ? 'winner' : state.endReason,
    winnerTeamId: state.winnerTeamId ?? winner?.id ?? null,
    turnStatus: winner ? 'waiting' : state.turnStatus,
    secondsLeft: winner ? 0 : state.secondsLeft,
    turn: winner ? null : state.turn,
  }
}

function countCorrect(results: readonly ItemResult[]): number {
  return results.filter((result) => result === 'correct').length
}

function addCompletedChallenge(chaos: NonNullable<MatchState['chaos']>, teamId: number, challenge: ChaosChallengeId): NonNullable<MatchState['chaos']> {
  const completed = chaos.completedChallenges[teamId] ?? []
  if (completed.includes(challenge)) return chaos
  const completedChallenges = { ...chaos.completedChallenges, [teamId]: [...completed, challenge] }
  const achievements = [...(chaos.achievements[teamId] ?? [])]
  const unlocked = [...achievements]
  if (completedChallenges[teamId]!.length >= 5 && !unlocked.includes('versatile')) unlocked.push('versatile')
  if ((completedChallenges[teamId]!.length >= 3) && !unlocked.includes('chaos-master')) unlocked.push('chaos-master')
  const added = unlocked.filter((id) => !achievements.includes(id))
  const labels = added.map((id) => chaosAchievementNames[id])
  return {
    ...chaos,
    completedChallenges,
    ...(added.length ? {
      achievements: { ...chaos.achievements, [teamId]: unlocked },
      lastEvent: { id: (chaos.lastEvent?.id ?? 0) + 1, teamId, label: `Conquista da partida: ${labels.join(', ')}!` },
    } : {}),
  }
}

function finishChaosDuel(state: MatchState, forfeitedTeamId?: number): MatchState {
  const chaos = state.chaos
  const duel = chaos?.duel
  if (!chaos || !duel || !state.turn) return state
  const [initiatorId, opponentId] = duel.teamIds
  const initiatorResults = state.turn.results
  const initiatorScore = countCorrect(initiatorResults)
  const opponentScore = countCorrect(duel.opponentResults)
  const duelWinnerId = forfeitedTeamId
    ? duel.teamIds.find((teamId) => teamId !== forfeitedTeamId) ?? null
    : initiatorScore === opponentScore ? null : initiatorScore > opponentScore ? initiatorId : opponentId
  const duelLoserId = forfeitedTeamId ?? (duelWinnerId === initiatorId ? opponentId : duelWinnerId === opponentId ? initiatorId : null)
  const shieldBlocked = !forfeitedTeamId && duelLoserId !== null && (chaos.shields[duelLoserId] ?? 0) > 0
  const scores = new Map<number, number>([
    [initiatorId, initiatorScore],
    [opponentId, opponentScore],
  ])
  const teams = state.teams.map((team) => {
    if (team.id !== initiatorId && team.id !== opponentId) return team
    if (team.id === forfeitedTeamId) return team
    const score = scores.get(team.id) ?? 0
    let movement = 1
    if (duelWinnerId === team.id) movement = 3
    else if (duelLoserId === team.id) movement = forfeitedTeamId || shieldBlocked ? 0 : -1
    return {
      ...team,
      position: Math.max(0, team.position + movement),
      correctAnswers: team.correctAnswers + score,
      completedCards: team.completedCards + 1,
      challengesCompleted: (team.challengesCompleted ?? 0) + 1,
      duelsPlayed: (team.duelsPlayed ?? 0) + 1,
      duelsWon: (team.duelsWon ?? 0) + (duelWinnerId === team.id ? 1 : 0),
      shieldsUsed: (team.shieldsUsed ?? 0) + (shieldBlocked && duelLoserId === team.id ? 1 : 0),
    }
  })
  const shields = shieldBlocked && duelLoserId !== null
    ? { ...chaos.shields, [duelLoserId]: Math.max(0, (chaos.shields[duelLoserId] ?? 0) - 1) }
    : chaos.shields
  let nextChaos: NonNullable<MatchState['chaos']> = {
    ...chaos,
    duel: undefined,
    phase: 'ready',
    challenge: null,
    shields,
  }
  if (forfeitedTeamId !== initiatorId) nextChaos = addCompletedChallenge(nextChaos, initiatorId, 'duel')
  if (forfeitedTeamId !== opponentId) nextChaos = addCompletedChallenge(nextChaos, opponentId, 'duel')
  const participantAchievements = { ...nextChaos.achievements }
  const newlyUnlocked: string[] = []
  for (const teamId of duel.teamIds) {
    if (teamId === forfeitedTeamId) continue
    const team = teams.find((entry) => entry.id === teamId)
    if ((team?.challengesCompleted ?? 0) >= 3 && !participantAchievements[teamId]?.includes('chaos-master')) {
      participantAchievements[teamId] = [...(participantAchievements[teamId] ?? []), 'chaos-master']
      newlyUnlocked.push(chaosAchievementNames['chaos-master'])
    }
  }
  if (duelWinnerId && !participantAchievements[duelWinnerId]?.includes('duelist')) {
    participantAchievements[duelWinnerId] = [...(participantAchievements[duelWinnerId] ?? []), 'duelist']
    newlyUnlocked.push('Duelista')
  }
  if (shieldBlocked && duelLoserId && !participantAchievements[duelLoserId]?.includes('guardian')) {
    participantAchievements[duelLoserId] = [...(participantAchievements[duelLoserId] ?? []), 'guardian']
    newlyUnlocked.push('Guardião')
  }
  const winnerTeam = teams
    .filter((team) => team.position >= state.boardLength)
    .sort((left, right) => (right.position - left.position) || ((scores.get(right.id) ?? 0) - (scores.get(left.id) ?? 0)))[0]
  if (winnerTeam && !participantAchievements[winnerTeam.id]?.includes('champion')) {
    participantAchievements[winnerTeam.id] = [...(participantAchievements[winnerTeam.id] ?? []), 'champion']
    newlyUnlocked.push('Campeão do Caos')
  }
  const eventId = (nextChaos.lastEvent?.id ?? 0) + 1
  const resultLabel = forfeitedTeamId
    ? `Duelo: ${duelWinnerId === initiatorId ? 'equipa desafiante' : 'equipa adversária'} venceu por desistência.`
    : duelWinnerId
    ? `Duelo: ${duelWinnerId === initiatorId ? 'equipa desafiante' : 'equipa adversária'} venceu ${Math.max(initiatorScore, opponentScore)}–${Math.min(initiatorScore, opponentScore)}.`
    : `Duelo empatado ${initiatorScore}–${opponentScore}: ambas as equipas avançam 1 casa.`
  nextChaos = {
    ...nextChaos,
    ...(Object.keys(participantAchievements).length ? { achievements: participantAchievements } : {}),
    lastEvent: { id: eventId, teamId: duelWinnerId ?? initiatorId, label: `${resultLabel}${shieldBlocked ? ' O escudo anulou o recuo.' : ''}${newlyUnlocked.length ? ` Conquista: ${newlyUnlocked.join(', ')}!` : ''}` },
  }
  const teamTurnsPlayed = {
    ...state.teamTurnsPlayed,
    [initiatorId]: (state.teamTurnsPlayed[initiatorId] ?? 0) + (forfeitedTeamId === initiatorId ? 0 : 1),
    [opponentId]: (state.teamTurnsPlayed[opponentId] ?? 0) + (forfeitedTeamId === opponentId ? 0 : 1),
  }
  const winner = teams.find((team) => team.id === winnerTeam?.id)
  const updated: MatchState = {
    ...state,
    teams,
    teamTurnsPlayed,
    turn: null,
    turnStatus: 'waiting',
    secondsLeft: 0,
    ...(winner ? { status: 'finished' as const, endReason: 'winner' as const, winnerTeamId: winner.id } : {}),
    chaos: nextChaos,
  }
  if (winner) return updated

  const opponentIndex = state.teams.findIndex((team) => team.id === opponentId)
  let nextTeamIndex = (opponentIndex + 1) % state.teams.length
  let attempts = 0
  while (attempts < state.teams.length) {
    const nextTeam = teams[nextTeamIndex]
    if (nextTeam && nextTeam.members.length > 0 && nextTeam.position < state.boardLength) break
    nextTeamIndex = (nextTeamIndex + 1) % state.teams.length
    attempts += 1
  }
  if (state.nextCardIndex >= state.deck.length) return endMatchForCardExhaustion(updated)
  const nextState: MatchState = {
    ...updated,
    currentTeamIndex: nextTeamIndex,
    turnStatus: 'waiting',
    secondsLeft: TURN_SECONDS,
    nextCardIndex: state.nextCardIndex + 1,
    turn: null,
    chaos: {
      ...nextChaos,
      phase: nextChaos.pendingChallenges[teams[nextTeamIndex]!.id]?.length ? 'instructions' : 'ready',
      challenge: nextChaos.pendingChallenges[teams[nextTeamIndex]!.id]?.[0] ?? null,
      memorySeconds: 0,
      hintItemIndex: null,
      activePower: null,
      powerUsed: false,
      frozenSeconds: 0,
      clockLimit: TURN_SECONDS,
    },
  }
  nextState.turn = makeTurn(nextState, nextTeamIndex, state.nextCardIndex)
  return nextState
}

export function selectChaosDuelItem(state: MatchState, teamId: number, itemIndex: number): MatchState {
  const duel = state.chaos?.duel
  if (state.status !== 'playing' || state.turnStatus !== 'active' || !duel
    || !Number.isInteger(itemIndex) || itemIndex < 0 || itemIndex >= 5) return state
  if (teamId === duel.teamIds[0] && state.turn?.teamId === teamId && state.turn.results[itemIndex] === 'pending') {
    return { ...state, turn: { ...state.turn, itemIndex } }
  }
  if (teamId === duel.teamIds[1] && duel.opponentResults[itemIndex] === 'pending') {
    return { ...state, chaos: { ...state.chaos!, duel: { ...duel, opponentItemIndex: itemIndex } } }
  }
  return state
}

export function resolveChaosDuelItem(state: MatchState, teamId: number, correct: boolean, itemIndex?: number): MatchState {
  const duel = state.chaos?.duel
  if (state.status !== 'playing' || state.turnStatus !== 'active' || !duel || !state.turn) return state
  if (teamId === duel.teamIds[0] && state.turn.teamId === teamId) {
    const targetIndex = itemIndex ?? state.turn.itemIndex
    if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= state.turn.results.length || state.turn.results[targetIndex] !== 'pending') return state
    const results = state.turn.results.map((result, index) => index === targetIndex ? (correct ? 'correct' : 'skipped') : result)
    const nextIndex = results.findIndex((result) => result === 'pending')
    const updated = { ...state, turn: { ...state.turn, results, itemIndex: nextIndex < 0 ? results.length : nextIndex } }
    return results.every((result) => result !== 'pending') && duel.opponentResults.every((result) => result !== 'pending')
      ? finishChaosDuel(updated)
      : updated
  }
  if (teamId === duel.teamIds[1]) {
    const targetIndex = itemIndex ?? duel.opponentItemIndex
    if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= duel.opponentResults.length || duel.opponentResults[targetIndex] !== 'pending') return state
    const opponentResults = duel.opponentResults.map((result, index) => index === targetIndex ? (correct ? 'correct' : 'skipped') : result)
    const nextIndex = opponentResults.findIndex((result) => result === 'pending')
    const updated = { ...state, chaos: { ...state.chaos!, duel: { ...duel, opponentResults, opponentItemIndex: nextIndex < 0 ? opponentResults.length : nextIndex } } }
    return state.turn!.results.every((result) => result !== 'pending') && opponentResults.every((result) => result !== 'pending')
      ? finishChaosDuel(updated)
      : updated
  }
  return state
}

export function resolveCurrentItem(
  state: MatchState,
  correct: boolean,
  itemIndex = state.turn?.itemIndex ?? -1,
  random: () => number = Math.random,
): MatchState {
  if (
    state.status !== 'playing'
    || state.turnStatus !== 'active'
    || !state.turn
    || Boolean(state.chaos?.duel)
    || !Number.isInteger(itemIndex)
    || itemIndex < 0
    || itemIndex >= state.turn.results.length
    || state.turn.results[itemIndex] !== 'pending'
  ) return state

  const result: ItemResult = correct ? 'correct' : 'skipped'
  const results = state.turn.results.map((item, index) => index === itemIndex ? result : item)
  const nextItemIndex = results.findIndex((item) => item === 'pending')
  const turn = { ...state.turn, results, itemIndex: nextItemIndex < 0 ? results.length : nextItemIndex }
  const allItemsResolved = nextItemIndex < 0
  const perfectCard = allItemsResolved && results.every((item) => item === 'correct')
  const doubleBonus = correct && (state.chaos?.challenge === 'double' || state.chaos?.activePower === 'multiplier') ? 1 : 0
  const perfectBonus = perfectCard && state.chaos?.challenge === 'all-or-nothing' ? 3 : 0
  const bonus = doubleBonus + perfectBonus
  const teams = state.teams.map((team) => team.id === state.turn!.teamId
    ? { ...team, correctAnswers: team.correctAnswers + (correct ? 1 : 0), completedCards: team.completedCards + (allItemsResolved ? 1 : 0),
      ...(state.chaos ? { bonusPoints: (team.bonusPoints ?? 0) + bonus, perfectCards: (team.perfectCards ?? 0) + (perfectCard ? 1 : 0), challengesCompleted: (team.challengesCompleted ?? 0) + (allItemsResolved && state.chaos.challenge ? 1 : 0), mimePerfectCards: (team.mimePerfectCards ?? 0) + (perfectCard && state.chaos.challenge === 'mime' ? 1 : 0) } : {}) }
    : team)
  const updated = {
    ...state,
    turn,
    teams,
    ...(allItemsResolved && state.chaos?.challenge ? {
      chaos: addCompletedChallenge(state.chaos, state.turn.teamId, state.chaos.challenge),
    } : {}),
  }
  let moved = correct || bonus ? addMovement(updated, state.turn.teamId, (correct ? 1 : 0) + bonus) : updated

  if (moved.status === 'playing' && moved.chaos && (correct || bonus)) {
    const landedTeam = moved.teams.find((team) => team.id === state.turn!.teamId)!
    const tile = chaosBoardTiles(moved.boardLength, moved.chaos.intensity).get(landedTeam.position)
    let eventLabel = ''
    if (tile === 'gift' && (moved.chaos.inventory[landedTeam.id]?.length ?? 0) < 3) {
      const choices: ChaosPowerId[] = ['freeze', 'multiplier', 'extra-time', 'new-card', 'lifeline']
      const index = Math.max(0, Math.min(choices.length - 1, Math.floor(random() * choices.length)))
      moved = awardChaosPower(moved, landedTeam.id, choices[index]!)
      eventLabel = 'Presente: a equipa ganhou um poder!'
    } else if (tile === 'gift') {
      eventLabel = 'Presente: o inventário já está cheio.'
    } else if (tile === 'star') {
      moved = addMovement({ ...moved, teams: moved.teams.map((team) => team.id === landedTeam.id
        ? { ...team, bonusPoints: (team.bonusPoints ?? 0) + 1 } : team) }, landedTeam.id, 1)
      eventLabel = 'Estrela: um ponto de bónus!'
    } else if (tile === 'lightning') {
      moved = { ...moved, secondsLeft: Math.min(15, moved.secondsLeft), chaos: { ...moved.chaos, clockLimit: 15 } }
      eventLabel = 'Relâmpago: até 15 segundos restantes!'
    } else if (tile === 'clock') {
      moved = { ...moved, secondsLeft: moved.secondsLeft + 10, chaos: { ...moved.chaos, clockLimit: moved.chaos.clockLimit + 10 } }
      eventLabel = 'Relógio: mais 10 segundos!'
    } else if (tile === 'wheel') {
      moved = { ...moved, chaos: { ...moved.chaos, pendingWheels: { ...moved.chaos.pendingWheels, [landedTeam.id]: (moved.chaos.pendingWheels[landedTeam.id] ?? 0) + 1 } } }
      eventLabel = 'Roleta conquistada: gira-a na próxima ronda da equipa!'
    } else if (tile === 'shield') {
      moved = { ...moved, chaos: { ...moved.chaos, shields: { ...moved.chaos.shields, [landedTeam.id]: (moved.chaos.shields[landedTeam.id] ?? 0) + 1 } } }
      eventLabel = 'Escudo conquistado: anula um recuo num duelo!'
    } else if (tile === 'duel' && moved.chaos.availableChallenges.includes('duel')) {
      const queued = moved.chaos.pendingChallenges[landedTeam.id] ?? []
      moved = { ...moved, chaos: { ...moved.chaos, pendingChallenges: { ...moved.chaos.pendingChallenges, [landedTeam.id]: [...queued, 'duel'] } } }
      eventLabel = 'Duelo: prepara-te para desafiar outra equipa na próxima ronda!'
    } else if ((tile === 'mime' || tile === 'mystery') && moved.chaos.availableChallenges.includes(tile)) {
      const queued = moved.chaos.pendingChallenges[landedTeam.id] ?? []
      moved = { ...moved, chaos: { ...moved.chaos, pendingChallenges: { ...moved.chaos.pendingChallenges, [landedTeam.id]: [...queued, tile] } } }
      eventLabel = tile === 'mime' ? 'Mímica: a próxima ronda será por gestos!' : 'Carta misteriosa na próxima ronda da equipa!'
    }
    if (eventLabel && moved.chaos) {
      moved = { ...moved, chaos: { ...moved.chaos, lastEvent: { id: (moved.chaos.lastEvent?.id ?? 0) + 1, teamId: landedTeam.id, label: eventLabel } } }
    }
  }

  if (moved.chaos) {
    const teamId = state.turn.teamId
    const team = moved.teams.find((entry) => entry.id === teamId)!
    const achievements = [...(moved.chaos.achievements[teamId] ?? [])]
    const unlocked: string[] = []
    const unlock = (condition: boolean, id: ChaosAchievementId, label: string) => {
      if (condition && !achievements.includes(id)) { achievements.push(id); unlocked.push(label) }
    }
    unlock(perfectCard, 'perfect-card', 'Carta perfeita')
    unlock(perfectCard && state.chaos?.challenge === 'lightning', 'lightning', 'Relâmpago')
    unlock((team.challengesCompleted ?? 0) >= 3, 'chaos-master', 'Mestre do Caos')
    unlock((team.mimePerfectCards ?? 0) >= 3, 'mime-master', 'Rei da mímica')
    unlock((moved.chaos.completedChallenges[teamId]?.length ?? 0) >= 5, 'versatile', 'Versátil')
    unlock(moved.status === 'finished' && moved.winnerTeamId === teamId, 'champion', 'Campeão do Caos')
    const previous = moved.chaos.lastEvent
    const isSameMove = previous && previous.id !== state.chaos?.lastEvent?.id
    if (unlocked.length || perfectCard) moved = { ...moved, chaos: { ...moved.chaos,
      achievements: { ...moved.chaos.achievements, [teamId]: achievements }, lastEvent: {
        id: isSameMove ? previous.id : (previous?.id ?? 0) + 1,
        teamId,
        label: `${isSameMove ? `${previous.label} ` : ''}${unlocked.length ? `Conquista da partida: ${unlocked.join(', ')}!` : 'Carta perfeita: 5/5!'}`,
      } } }
  }

  if (moved.status === 'finished') return moved
  if (turn.itemIndex >= turn.results.length) return advanceTurn(moved)
  return moved
}

export function forfeitTeam(state: MatchState, teamId: number): MatchState {
  if (state.status !== 'playing') return state
  const team = state.teams.find((entry) => entry.id === teamId)
  if (!team || team.members.length > 0) return state

  const teams = state.teams
  const activeTeams = teams.filter((entry) => entry.id !== teamId && entry.members.length > 0)
  if (state.chaos?.duel?.teamIds.includes(teamId) && activeTeams.length > 1) {
    return finishChaosDuel(state, teamId)
  }
  if (activeTeams.length <= 1) {
    const winnerTeamId = activeTeams[0]?.id ?? null
    let chaos = state.chaos
      ? { ...state.chaos, duel: undefined, phase: 'ready' as const, challenge: null }
      : undefined
    if (chaos && winnerTeamId && !chaos.achievements[winnerTeamId]?.includes('champion')) {
      chaos = {
        ...chaos,
        achievements: { ...chaos.achievements, [winnerTeamId]: [...(chaos.achievements[winnerTeamId] ?? []), 'champion'] },
        lastEvent: { id: (chaos.lastEvent?.id ?? 0) + 1, teamId: winnerTeamId, label: `Conquista da partida: ${chaosAchievementNames.champion}!` },
      }
    }
    return {
      ...state,
      teams,
      status: 'finished',
      endReason: 'winner',
      turnStatus: 'waiting',
      secondsLeft: 0,
      turn: null,
      winnerTeamId,
      ...(chaos ? { chaos } : {}),
    }
  }

  const forfeited = { ...state, teams }
  return currentTeam(state)?.id === teamId ? advanceTurn(forfeited) : forfeited
}

export function tickMatch(state: MatchState, _random: () => number = Math.random): MatchState {
  if (state.status === 'playing' && state.turnStatus === 'waiting' && state.chaos?.phase === 'memory' && state.turn) {
    if (state.chaos.memorySeconds <= 1) return startPreparedChaosTurn({ ...state, chaos: { ...state.chaos, phase: 'ready', memorySeconds: 0 } })
    return { ...state, chaos: { ...state.chaos, memorySeconds: state.chaos.memorySeconds - 1 } }
  }
  if (state.status !== 'playing' || state.turnStatus !== 'active' || !state.turn) return state
  if (state.chaos?.duel) {
    if (state.secondsLeft <= 1) return finishChaosDuel({ ...state, secondsLeft: 0 })
    return { ...state, secondsLeft: state.secondsLeft - 1 }
  }
  if (state.chaos && state.chaos.frozenSeconds > 0) return { ...state, chaos: { ...state.chaos, frozenSeconds: state.chaos.frozenSeconds - 1 } }
  if (state.secondsLeft <= 1) return advanceTurn({ ...state, secondsLeft: 0 })
  return { ...state, secondsLeft: state.secondsLeft - 1 }
}

export function currentTeam(state: MatchState): MatchTeam | undefined {
  return state.teams[state.currentTeamIndex]
}

export function currentItemResult(state: MatchState): ItemResult | undefined {
  return state.turn?.results[state.turn.itemIndex]
}
