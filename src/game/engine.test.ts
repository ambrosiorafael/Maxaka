import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { localCards } from './catalog.ts'
import { forbiddenWordsForCardItem, type ChaosEnrichment } from './chaos-enrichment.ts'
import {
  forfeitTeam,
  beginChaosChallenge,
  prepareChaosChallenge,
  resolveChaosDuelItem,
  replaceCurrentTurnCard,
  resolveCurrentItem,
  selectChaosDuelItem,
  selectCurrentItem,
  startCurrentTurn,
  startMatch,
  tickMatch,
  activateChaosPower,
  DEFAULT_BOARD_LENGTH,
  TURN_SECONDS,
} from './engine.ts'

const humanTeams = [
  {
    id: 1,
    name: 'Equipa 1',
    color: 'orange',
    members: [
      { id: 'human-1', name: 'Mia', avatar: 'maxaka-01' },
      { id: 'human-2', name: 'Noa', avatar: 'maxaka-02' },
    ],
  },
  {
    id: 2,
    name: 'Equipa 2',
    color: 'blue',
    members: [
      { id: 'human-3', name: 'Lina', avatar: 'maxaka-03' },
      { id: 'human-4', name: 'Ayo', avatar: 'maxaka-04' },
    ],
  },
]

describe('MAXAKA match engine', () => {
  it('runs distinct simultaneous duel cards and awards the winner three spaces', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'normal' } })
    match = beginChaosChallenge(prepareChaosChallenge(match, 'duel'))
    const duel = match.chaos?.duel
    assert.ok(duel)
    assert.equal(match.turnStatus, 'active')
    assert.equal(match.secondsLeft, TURN_SECONDS)
    assert.notEqual(match.turn?.card.id, duel.opponentCard.id)
    assert.equal(resolveCurrentItem(match, true), match)

    match = selectChaosDuelItem(match, duel.teamIds[0], 2)
    match = resolveChaosDuelItem(match, duel.teamIds[0], true, 2)
    for (let index = 0; index < 5; index += 1) {
      if (index !== 2) match = resolveChaosDuelItem(match, duel.teamIds[0], index < 3, index)
    }
    match = resolveChaosDuelItem(match, duel.teamIds[1], true, 0)
    match = resolveChaosDuelItem(match, duel.teamIds[1], true, 1)
    for (let index = 2; index < 5; index += 1) match = resolveChaosDuelItem(match, duel.teamIds[1], false, index)

    const winner = match.teams.find((team) => team.id === duel.teamIds[0])!
    const loser = match.teams.find((team) => team.id === duel.teamIds[1])!
    assert.equal(winner.position, 3)
    assert.equal(loser.position, 0)
    assert.equal(winner.duelsWon, 1)
    assert.equal(loser.duelsPlayed, 1)
    assert.ok(match.chaos?.achievements[winner.id]?.includes('duelist'))
    assert.equal(match.chaos?.duel, undefined)
    assert.equal(match.turn?.teamId, winner.id)
  })

  it('consumes a shield on a duel loss and advances both teams on a tie', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'normal' } })
    match = beginChaosChallenge(prepareChaosChallenge(match, 'duel'))
    const duel = match.chaos!.duel!
    const [winnerId, loserId] = duel.teamIds
    match = {
      ...match,
      teams: match.teams.map((team) => ({ ...team, position: team.id === winnerId ? 2 : 4 })),
      chaos: { ...match.chaos!, shields: { ...match.chaos!.shields, [loserId]: 1 } },
    }
    for (let index = 0; index < 2; index += 1) match = resolveChaosDuelItem(match, winnerId, true, index)
    for (let index = 2; index < 5; index += 1) match = resolveChaosDuelItem(match, winnerId, false, index)
    for (let index = 0; index < 5; index += 1) match = resolveChaosDuelItem(match, loserId, index === 0, index)
    assert.equal(match.teams.find((team) => team.id === winnerId)?.position, 5)
    assert.equal(match.teams.find((team) => team.id === loserId)?.position, 4)
    assert.equal(match.chaos?.shields[loserId], 0)
    assert.equal(match.teams.find((team) => team.id === loserId)?.shieldsUsed, 1)
    assert.ok(match.chaos?.achievements[loserId]?.includes('guardian'))

    let tie = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'normal' } })
    tie = beginChaosChallenge(prepareChaosChallenge(tie, 'duel'))
    const tieDuel = tie.chaos!.duel!
    for (let index = 0; index < 5; index += 1) {
      tie = resolveChaosDuelItem(tie, tieDuel.teamIds[0], index < 2, index)
      tie = resolveChaosDuelItem(tie, tieDuel.teamIds[1], index < 2, index)
    }
    assert.equal(tie.teams.find((team) => team.id === tieDuel.teamIds[0])?.position, 1)
    assert.equal(tie.teams.find((team) => team.id === tieDuel.teamIds[1])?.position, 1)
  })

  it('ends an unfinished duel when its shared timer expires', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'normal' } })
    match = beginChaosChallenge(prepareChaosChallenge(match, 'duel'))
    for (let second = 0; second < TURN_SECONDS; second += 1) match = tickMatch(match)
    assert.equal(match.chaos?.duel, undefined)
    assert.equal(match.turnStatus, 'waiting')
    assert.equal(match.teams.reduce((sum, team) => sum + (team.duelsPlayed ?? 0), 0), 2)
  })

  it('resolves a duel if one participating team forfeits in a match with other active teams', () => {
    const teams = [...humanTeams, {
      id: 3,
      name: 'Equipa 3',
      color: 'green',
      members: [
        { id: 'human-5', name: 'Ena', avatar: 'maxaka-05' },
        { id: 'human-6', name: 'Uma', avatar: 'maxaka-06' },
      ],
    }]
    let match = startMatch(teams, localCards, { random: () => 0.4, chaos: { intensity: 'normal' } })
    match = beginChaosChallenge(prepareChaosChallenge(match, 'duel'))
    const forfeitedTeamId = match.chaos!.duel!.teamIds[1]
    const winnerTeamId = match.chaos!.duel!.teamIds[0]
    const expectedNextTeamId = teams[(teams.findIndex((team) => team.id === forfeitedTeamId) + 1) % teams.length]!.id
    match = { ...match, teams: match.teams.map((team) => team.id === forfeitedTeamId ? { ...team, members: [] } : team) }
    match = forfeitTeam(match, forfeitedTeamId)

    assert.equal(match.status, 'playing')
    assert.equal(match.chaos?.duel, undefined)
    assert.equal(match.teams.find((team) => team.id === winnerTeamId)?.duelsWon, 1)
    assert.equal(match.turn?.teamId, expectedNextTeamId)
  })

  it('mantém o cronómetro parado nas instruções e aplica tempos do Caos apenas à ronda', () => {
    for (const [challenge, expected] of [['lightning', 15], ['extra-time', 45]] as const) {
      let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'normal' } })
      match = prepareChaosChallenge(match, challenge)
      assert.equal(match.chaos?.phase, 'instructions')
      assert.equal(startCurrentTurn(match), match)
      assert.equal(tickMatch(match), match)
      match = beginChaosChallenge(match)
      assert.equal(match.secondsLeft, expected)
      assert.equal(tickMatch(match).secondsLeft, expected - 1)
      for (let i = 0; i < 5; i += 1) match = resolveCurrentItem(match, false)
      assert.equal(match.chaos?.challenge, null)
      assert.equal(startCurrentTurn(match).secondsLeft, 30)
    }
  })

  it('aguarda oito segundos de memorização antes da ronda e bloqueia respostas antecipadas', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'normal' } })
    match = beginChaosChallenge(prepareChaosChallenge(match, 'memory'))
    assert.equal(match.chaos?.memorySeconds, 8)
    assert.equal(match.turnStatus, 'waiting')
    assert.equal(startCurrentTurn(match), match)
    assert.equal(resolveCurrentItem(match, true), match)
    for (let i = 0; i < 7; i += 1) {
      match = tickMatch(match)
      assert.equal(match.secondsLeft, 30)
      assert.equal(match.turnStatus, 'waiting')
    }
    match = tickMatch(match)
    assert.equal(match.chaos?.phase, 'active')
    assert.equal(match.turnStatus, 'active')
    assert.equal(match.secondsLeft, 30)
  })

  it('contabiliza acertos e bónus separadamente e não duplica respostas', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'leve' } })
    match = beginChaosChallenge(prepareChaosChallenge(match, 'double'))
    const teamId = match.turn!.teamId
    match = resolveCurrentItem(match, true, 0)
    assert.equal(match.teams.find((team) => team.id === teamId)?.correctAnswers, 1)
    assert.equal(match.teams.find((team) => team.id === teamId)?.bonusPoints, 1)
    assert.equal(match.teams.find((team) => team.id === teamId)?.position, 2)
    assert.equal(resolveCurrentItem(match, true, 0), match)
  })

  it('concede o bónus de tudo ou nada só com cinco acertos', () => {
    for (const perfect of [false, true]) {
      let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'extremo' } })
      match = beginChaosChallenge(prepareChaosChallenge(match, 'all-or-nothing'))
      const teamId = match.turn!.teamId
      for (let i = 0; i < 5; i += 1) match = resolveCurrentItem(match, perfect || i !== 4)
      const team = match.teams.find((entry) => entry.id === teamId)!
      assert.equal(team.correctAnswers, perfect ? 5 : 4)
      assert.equal(team.bonusPoints, perfect ? 3 : 0)
      assert.equal(team.perfectCards, perfect ? 1 : 0)
      assert.equal(team.challengesCompleted, 1)
      assert.equal(team.position, perfect ? 8 : 4)
    }
  })

  it('joga uma partida Caos até à vitória sem misturar acertos e bónus', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'normal' } })
    let turns = 0
    while (match.status === 'playing') {
      assert.ok(++turns < 50)
      match = prepareChaosChallenge(match, turns % 2 ? 'double' : 'lightning')
      match = beginChaosChallenge(match)
      for (let i = 0; i < 5 && match.turnStatus === 'active' && match.status === 'playing'; i += 1) {
        match = resolveCurrentItem(match, true)
      }
    }
    assert.equal(match.endReason, 'winner')
    assert.equal(match.secondsLeft, 0)
    assert.ok(match.winnerTeamId)
    for (const team of match.teams) assert.equal(team.position, team.correctAnswers + (team.bonusPoints ?? 0))
    assert.equal(resolveCurrentItem(match, true), match)
  })

  it('desbloqueia conquistas apenas uma vez a partir de feitos reais da partida', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, boardLength: 99, chaos: { intensity: 'leve' } })
    const id = match.turn!.teamId
    for (let round = 0; round < 3; round += 1) {
      match = beginChaosChallenge(prepareChaosChallenge(match, 'lightning'))
      for (let i = 0; i < 5; i += 1) match = resolveCurrentItem(match, true)
      assert.equal(match.chaos?.achievements[id].filter((entry) => entry === 'perfect-card').length, 1)
      if (round < 2) {
        match = startCurrentTurn(match)
        for (let i = 0; i < 5; i += 1) match = resolveCurrentItem(match, false)
      }
    }
    assert.ok(match.chaos?.achievements[id].includes('lightning'))
    assert.ok(match.chaos?.achievements[id].includes('chaos-master'))
    assert.equal(match.teams.find((team) => team.id === id)?.challengesCompleted, 3)
  })

  it('desbloqueia variedade após cinco desafios distintos e Campeão ao vencer em Caos', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, boardLength: 99, chaos: { intensity: 'normal' } })
    const targetTeamId = match.turn!.teamId
    for (const challenge of ['double', 'lightning', 'mime', 'mystery', 'one-word'] as const) {
      match = beginChaosChallenge(prepareChaosChallenge(match, challenge))
      for (let item = 0; item < 5; item += 1) match = resolveCurrentItem(match, false)
      if (match.turn?.teamId !== targetTeamId) {
        match = startCurrentTurn(match)
        for (let item = 0; item < 5; item += 1) match = resolveCurrentItem(match, false)
      }
    }
    assert.ok(match.chaos?.achievements[targetTeamId]?.includes('versatile'))

    let winnerMatch = startMatch(humanTeams, localCards, { random: () => 0.4, boardLength: 2, chaos: { intensity: 'normal' } })
    const winnerTeamId = winnerMatch.turn!.teamId
    winnerMatch = startCurrentTurn(winnerMatch)
    winnerMatch = resolveCurrentItem(winnerMatch, true)
    winnerMatch = resolveCurrentItem(winnerMatch, true)
    assert.equal(winnerMatch.winnerTeamId, winnerTeamId)
    assert.ok(winnerMatch.chaos?.achievements[winnerTeamId]?.includes('champion'))
  })

  it('regista Rei da mímica apenas depois de três cartas perfeitas nesse desafio', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, boardLength: 99, chaos: { intensity: 'leve' } })
    const id = match.turn!.teamId
    match = { ...match, teams: match.teams.map((team) => team.id === id ? { ...team, mimePerfectCards: 2 } : team) }
    match = beginChaosChallenge(prepareChaosChallenge(match, 'mime'))
    for (let i = 0; i < 4; i += 1) {
      match = resolveCurrentItem(match, true)
      assert.equal(match.chaos?.achievements[id].includes('mime-master'), false)
    }
    match = resolveCurrentItem(match, true)
    assert.equal(match.chaos?.achievements[id].includes('mime-master'), true)
  })

  it('atribui o presente ao chegar, consome o poder uma vez e congela durante cinco segundos', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'extremo' } })
    const target = match.turn!.teamId
    let actions = 0
    while ((match.chaos?.inventory[target].length ?? 0) === 0) {
      assert.ok(++actions < 40)
      if (match.turnStatus === 'waiting') match = startCurrentTurn(match)
      else match = resolveCurrentItem(match, true, undefined, () => 0)
    }
    assert.equal(match.teams.find((team) => team.id === target)?.position, 9)
    assert.deepEqual(match.chaos?.inventory[target], ['freeze'])
    const before = match.secondsLeft
    match = activateChaosPower(match, target, 'freeze')
    assert.equal(match.chaos?.inventory[target].length, 0)
    assert.equal(match.teams.find((team) => team.id === target)?.powersUsed, 1)
    assert.equal(activateChaosPower(match, target, 'freeze'), match)
    for (let i = 0; i < 5; i += 1) match = tickMatch(match)
    assert.equal(match.secondsLeft, before)
    assert.equal(tickMatch(match).secondsLeft, before - 1)
  })

  it('não acumula multiplicadores e não ativa outra casa após o bónus da estrela', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'extremo' } })
    const id = match.turn!.teamId
    match = { ...match, teams: match.teams.map((team) => team.id === id ? { ...team, position: 20 } : team), chaos: { ...match.chaos!, inventory: { [id]: ['multiplier'] } } }
    match = beginChaosChallenge(prepareChaosChallenge(match, 'double'))
    assert.equal(activateChaosPower(match, id, 'multiplier'), match)
    // Sem multiplicador extra, duas casas de avanço terminam na 22; a estrela 21 foi apenas atravessada.
    match = resolveCurrentItem(match, true)
    assert.equal(match.teams.find((team) => team.id === id)?.position, 22)
    assert.equal(match.teams.find((team) => team.id === id)?.bonusPoints, 1)
  })

  it('atribui bónus de estrela somente quando termina o movimento nessa casa', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'extremo' } })
    const id = match.turn!.teamId
    match = { ...match, teams: match.teams.map((team) => team.id === id ? { ...team, position: 20 } : team) }
    match = resolveCurrentItem(startCurrentTurn(match), true)
    const team = match.teams.find((item) => item.id === id)!
    assert.equal(team.position, 22)
    assert.equal(team.correctAnswers, 1)
    assert.equal(team.bonusPoints, 1)
  })

  it('ativa relâmpago e relógio apenas ao parar nas casas correspondentes', () => {
    let match = startCurrentTurn(startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'extremo' } }))
    const id = match.turn!.teamId
    match = { ...match, teams: match.teams.map((team) => team.id === id ? { ...team, position: 2 } : team) }
    match = resolveCurrentItem(match, true)
    assert.equal(match.secondsLeft, 15)
    assert.match(match.chaos?.lastEvent?.label ?? '', /Relâmpago/)
    const eventId = match.chaos!.lastEvent!.id
    assert.equal(resolveCurrentItem(match, true, 0), match)
    assert.equal(match.chaos?.lastEvent?.id, eventId)
    match = { ...match, teams: match.teams.map((team) => team.id === id ? { ...team, position: 14 } : team) }
    match = resolveCurrentItem(match, true)
    assert.equal(match.secondsLeft, 25)
    assert.match(match.chaos?.lastEvent?.label ?? '', /Relógio/)
  })

  it('reserva a roleta para a próxima ronda da equipa sem ativação duplicada', () => {
    let match = startCurrentTurn(startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'extremo' } }))
    const id = match.turn!.teamId
    match = { ...match, teams: match.teams.map((team) => team.id === id ? { ...team, position: 26 } : team) }
    match = resolveCurrentItem(match, true, 0)
    assert.equal(match.chaos?.pendingWheels[id], 1)
    assert.equal(resolveCurrentItem(match, true, 0), match)
    for (let i = 1; i < 5; i += 1) match = resolveCurrentItem(match, false, i)
    match = startCurrentTurn(match)
    for (let i = 0; i < 5; i += 1) match = resolveCurrentItem(match, false, i)
    assert.equal(match.turn?.teamId, id)
    assert.equal(startCurrentTurn(match), match)
    match = prepareChaosChallenge(match, 'lightning')
    match = beginChaosChallenge(match)
    assert.equal(match.turnStatus, 'active')
    assert.equal(match.chaos?.pendingWheels[id], 0)
    assert.equal(match.secondsLeft, 15)
  })

  it('prepara mímica ou carta misteriosa na próxima ronda da equipa que chegou à casa', () => {
    for (const [position, challenge] of [[5, 'mime'], [17, 'mystery']] as const) {
      let match = startCurrentTurn(startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'extremo' } }))
      const id = match.turn!.teamId
      match = { ...match, teams: match.teams.map((team) => team.id === id ? { ...team, position } : team) }
      match = resolveCurrentItem(match, true, 0)
      assert.deepEqual(match.chaos?.pendingChallenges[id], [challenge])
      for (let i = 1; i < 5; i += 1) match = resolveCurrentItem(match, false, i)
      match = startCurrentTurn(match)
      for (let i = 0; i < 5; i += 1) match = resolveCurrentItem(match, false, i)
      assert.equal(match.turn?.teamId, id)
      assert.equal(match.chaos?.phase, 'instructions')
      assert.equal(match.chaos?.challenge, challenge)
      assert.equal(startCurrentTurn(match), match)
      match = beginChaosChallenge(match)
      assert.equal(match.turnStatus, 'active')
      assert.deepEqual(match.chaos?.pendingChallenges[id], [])
    }
  })

  it('não agenda mímica quando a comunicação necessária não existe', () => {
    let match = startCurrentTurn(startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'extremo', availableChallenges: ['lightning'] } }))
    const id = match.turn!.teamId
    match = { ...match, teams: match.teams.map((team) => team.id === id ? { ...team, position: 5 } : team) }
    match = resolveCurrentItem(match, true)
    assert.deepEqual(match.chaos?.pendingChallenges[id], [])
  })

  it('não inicia palavra proibida para uma carta sem revisão humana completa', () => {
    const match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'normal' } })
    assert.equal(prepareChaosChallenge(match, 'forbidden'), match)
  })

  it('permite palavra proibida apenas com cinco itens revistos e usa a lista do item certo', () => {
    const card = localCards[0]!
    const reviewed: ChaosEnrichment[] = card.items.map((item) => ({ id: item.id, difficulty: 'medio', forbidden: ['um', 'dois', 'três', 'quatro', 'cinco'], status: 'aprovado', reviewer: 'Revisor de teste', reviewedAt: '2026-12-01', hint: item.hint || 'Pista de teste.' }))
    let match = startMatch(humanTeams, [card], { random: () => 0.4, chaos: { intensity: 'normal' } })
    match = prepareChaosChallenge(match, 'forbidden', reviewed)
    assert.equal(match.chaos?.phase, 'instructions')
    match = beginChaosChallenge(match)
    assert.deepEqual(forbiddenWordsForCardItem(match.turn!.card, match.turn!.itemIndex, reviewed), ['um', 'dois', 'três', 'quatro', 'cinco'])
    match = resolveCurrentItem(match, true)
    assert.equal(match.turn?.itemIndex, 1)
    assert.equal(forbiddenWordsForCardItem(card, 1), null)
  })

  it('mantém outras roletas pendentes quando um desafio direto ou memória começa', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'extremo' } })
    const id = match.turn!.teamId
    match = { ...match, chaos: { ...match.chaos!, phase: 'instructions', challenge: 'mystery', pendingChallenges: { [id]: ['mystery'] }, pendingWheels: { [id]: 2 } } }
    match = beginChaosChallenge(match)
    assert.equal(match.turnStatus, 'active')
    assert.equal(match.chaos?.pendingWheels[id], 2)
    assert.deepEqual(match.chaos?.pendingChallenges[id], [])
    match = { ...match, turnStatus: 'waiting', chaos: { ...match.chaos!, phase: 'instructions', challenge: 'memory' } }
    match = beginChaosChallenge(match)
    for (let i = 0; i < 8; i += 1) match = tickMatch(match)
    assert.equal(match.turnStatus, 'active')
    assert.equal(match.chaos?.pendingWheels[id], 1)
  })

  it('aplica tempo extra e multiplicador sem acumular poderes na mesma ronda', () => {
    for (const power of ['extra-time', 'multiplier'] as const) {
      let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'leve' } })
      const id = match.turn!.teamId
      match = { ...match, chaos: { ...match.chaos!, inventory: { [id]: [power, 'freeze'] } } }
      assert.equal(activateChaosPower(match, id, power), match)
      match = startCurrentTurn(match)
      match = activateChaosPower(match, id, power)
      assert.equal(match.teams.find((team) => team.id === id)?.powersUsed, 1)
      assert.equal(activateChaosPower(match, id, 'freeze'), match)
      if (power === 'extra-time') assert.equal(match.secondsLeft, 40)
      else {
        match = resolveCurrentItem(match, true)
        const team = match.teams.find((entry) => entry.id === id)!
        assert.equal(team.position, 2)
        assert.equal(team.correctAnswers, 1)
        assert.equal(team.bonusPoints, 1)
      }
    }
  })

  it('regista Estratega quando o terceiro poder é realmente consumido', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'normal' } })
    const id = match.turn!.teamId
    match = { ...match, teams: match.teams.map((team) => team.id === id ? { ...team, powersUsed: 2 } : team), chaos: { ...match.chaos!, inventory: { [id]: ['freeze'] } } }
    match = activateChaosPower(startCurrentTurn(match), id, 'freeze')
    assert.equal(match.teams.find((team) => team.id === id)?.powersUsed, 3)
    assert.deepEqual(match.chaos?.achievements[id], ['strategist'])
    assert.match(match.chaos?.lastEvent?.label ?? '', /Estratega/)
    assert.equal(activateChaosPower(match, id, 'freeze'), match)
  })

  it('troca a carta apenas antes da revelação e sem voltar a distribuir a anterior', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4, chaos: { intensity: 'normal' } })
    const id = match.turn!.teamId
    const firstId = match.turn!.card.id
    const replacementId = match.deck[match.nextCardIndex]!.id
    match = { ...match, chaos: { ...match.chaos!, inventory: { [id]: ['new-card'] } } }
    match = activateChaosPower(match, id, 'new-card')
    assert.equal(match.turn?.card.id, replacementId)
    assert.equal(match.nextCardIndex, 2)
    assert.equal(match.chaos?.inventory[id].length, 0)
    assert.equal(activateChaosPower(match, id, 'new-card'), match)
    match = startCurrentTurn(match)
    for (let i = 0; i < 5; i += 1) match = resolveCurrentItem(match, false)
    assert.notEqual(match.turn?.card.id, firstId)
    assert.notEqual(match.turn?.card.id, replacementId)
  })

  it('só consome salva-vidas quando existe pista para o item selecionado', () => {
    for (const withHint of [true, false]) {
      const card = localCards.find((entry) => Boolean(entry.items[0].hint.trim()) === withHint)!
      let match = startMatch(humanTeams, [card], { random: () => 0.4, chaos: { intensity: 'normal' } })
      const id = match.turn!.teamId
      match = { ...match, chaos: { ...match.chaos!, inventory: { [id]: ['lifeline'] } } }
      match = startCurrentTurn(match)
      const used = activateChaosPower(match, id, 'lifeline')
      if (withHint) {
        assert.notEqual(used, match)
        assert.equal(used.chaos?.hintItemIndex, 0)
        assert.deepEqual(used.chaos?.inventory[id], [])
      } else {
        assert.equal(used, match)
        assert.deepEqual(used.chaos?.inventory[id], ['lifeline'])
      }
    }
  })
  it('starts a shuffled human match with a 31-step track, 30-second turn, and five card items', () => {
    const waiting = startMatch(humanTeams, localCards, { random: () => 0.5 })

    assert.equal(DEFAULT_BOARD_LENGTH, 31)
    assert.equal(waiting.status, 'playing')
    assert.equal(waiting.turnStatus, 'waiting')
    assert.equal(waiting.secondsLeft, TURN_SECONDS)
    assert.equal(waiting.boardLength, DEFAULT_BOARD_LENGTH)
    assert.equal(waiting.turn?.results.length, 5)
    assert.equal(waiting.turn?.role, 'human-gives')
    assert.equal(tickMatch(waiting), waiting)
    assert.equal(resolveCurrentItem(waiting, true), waiting)

    const active = startCurrentTurn(waiting)
    assert.equal(active.turnStatus, 'active')
    assert.equal(tickMatch(active).secondsLeft, TURN_SECONDS - 1)
  })

  it('lets players select any pending card position and moves only for a correct answer', () => {
    let match = startCurrentTurn(startMatch(humanTeams, localCards, { random: () => 0.4 }))
    const teamId = match.turn?.teamId

    match = selectCurrentItem(match, 3)
    assert.equal(match.turn?.itemIndex, 3)
    match = resolveCurrentItem(match, true, 3)
    assert.equal(match.turn?.results[3], 'correct')
    assert.equal(match.turn?.itemIndex, 0)
    assert.equal(match.teams.find((team) => team.id === teamId)?.position, 1)

    match = selectCurrentItem(match, 1)
    match = resolveCurrentItem(match, false, 1)
    assert.equal(match.turn?.results[1], 'skipped')
    assert.equal(match.teams.find((team) => team.id === teamId)?.position, 1)
    assert.equal(selectCurrentItem(match, 3), match)
  })

  it('keeps option content unique within a match deck', () => {
    const cards = localCards.slice(0, 100)
    const match = startMatch(humanTeams, cards, { random: () => 0.4 })
    const allItems = match.deck.flatMap((card) => card.items.map((item) => item.id))

    assert.equal(new Set(allItems).size, allItems.length)
    assert.equal(new Set(match.deck.map((card) => card.id)).size, match.deck.length)
    assert.equal(new Set(match.deck.map((card) => card.items.map((item) => item.id).sort().join('|'))).size, match.deck.length)
  })

  it('advances through the whole shared catalogue without repeating a card or content', () => {
    let match = startMatch(humanTeams, localCards, { random: () => 0.4 })
    const cardIds = new Set<string>()
    const contentIds = new Set<string>()

    while (match.status === 'playing') {
      assert.ok(match.turn)
      const card = match.turn.card
      assert.equal(cardIds.has(card.id), false)
      cardIds.add(card.id)
      for (const item of card.items) {
        assert.equal(contentIds.has(item.id), false)
        contentIds.add(item.id)
      }
      match = startCurrentTurn(match)
      for (let index = 0; index < 5; index += 1) match = resolveCurrentItem(match, false)
    }

    assert.equal(match.endReason, 'cards-exhausted')
    assert.equal(cardIds.size, localCards.length)
    assert.equal(contentIds.size, localCards.length * 5)
  })

  it('does not recycle terms when local history exhausts all available cards', () => {
    const usedContentIds = new Set(localCards.flatMap((card) => card.items.map((item) => item.id)))
    assert.throws(
      () => startMatch(humanTeams, localCards, { random: () => 0, usedContentIds }),
      /conteúdos inéditos/,
    )
  })

  it('excludes content already used in earlier local matches', () => {
    const usedContentIds = new Set(localCards[0]!.items.map((item) => item.id))
    const match = startMatch(humanTeams, localCards, { random: () => 0, usedContentIds })

    assert.ok(match.deck.every((card) => card.items.every((item) => !usedContentIds.has(item.id))))
  })

  it('advances the deck cursor when another online match reserved the pending card', () => {
    const deck = localCards.slice(0, 5)
    let match = startCurrentTurn(startMatch(humanTeams, deck, { random: () => 0 }))
    for (let item = 0; item < 5; item += 1) match = resolveCurrentItem(match, false)

    const pendingCard = match.turn?.card
    const replacementCard = match.deck[3]
    assert.ok(pendingCard)
    assert.ok(replacementCard)
    const replaced = replaceCurrentTurnCard(match, replacementCard)
    assert.equal(replaced.turn?.card.id, replacementCard.id)
    assert.equal(replaced.nextCardIndex, 4)

    let nextTurn = startCurrentTurn(replaced)
    for (let item = 0; item < 5; item += 1) nextTurn = resolveCurrentItem(nextTurn, false)
    assert.equal(nextTurn.turn?.card.id, replaced.deck[4]?.id)
    assert.notEqual(nextTurn.turn?.card.id, pendingCard.id)
  })

  it('does not recycle a single card when a match has only one card', () => {
    let match = startCurrentTurn(startMatch(humanTeams, [localCards[0]!], { random: () => 0 }))
    for (let item = 0; item < 5; item += 1) match = resolveCurrentItem(match, false)

    assert.equal(match.status, 'finished')
    assert.equal(match.endReason, 'cards-exhausted')
    assert.equal(match.turn, null)
  })

  it('advances the turn when its 30-second timer expires', () => {
    let match = startCurrentTurn(startMatch(humanTeams, localCards, { random: () => 0.4 }))
    const firstCardId = match.turn?.card.id
    for (let second = 0; second < TURN_SECONDS; second += 1) match = tickMatch(match)

    assert.equal(match.secondsLeft, TURN_SECONDS)
    assert.notEqual(match.turn?.card.id, firstCardId)
    assert.notEqual(match.turn?.teamId, humanTeams[0]?.id)
    assert.equal(match.turnStatus, 'waiting')
  })

  it('ends immediately when the first team reaches the finish and locks further scoring', () => {
    let match = startCurrentTurn(startMatch(humanTeams, localCards, { random: () => 0.4, boardLength: 2 }))
    match = resolveCurrentItem(match, true)
    match = resolveCurrentItem(match, true)

    assert.equal(match.status, 'finished')
    assert.equal(match.winnerTeamId, 1)
    assert.equal(match.teams.find((team) => team.id === 1)?.position, 2)
    assert.equal(match.secondsLeft, 0)
    assert.equal(match.turn, null)
    assert.equal(match.teams.find((team) => team.id === 1)?.correctAnswers, 2)
    assert.equal(match.teams.find((team) => team.id === 1)?.completedCards, 0)
    assert.equal(resolveCurrentItem(match, true), match)
    assert.equal(tickMatch(match), match)
  })

  it('awards a forfeit to the remaining team when the last player leaves', () => {
    const match = startCurrentTurn(startMatch(humanTeams, localCards, { random: () => 0 }))
    const withoutFirstTeam = {
      ...match,
      teams: match.teams.map((team) => team.id === 1 ? { ...team, members: [] } : team),
    }

    const forfeited = forfeitTeam(withoutFirstTeam, 1)
    assert.equal(forfeited.status, 'finished')
    assert.equal(forfeited.winnerTeamId, 2)
    assert.equal(forfeited.teams.find((team) => team.id === 1)?.position, 0)
  })

  it('counts correct answers and fully resolved cards across turns', () => {
    let match = startCurrentTurn(startMatch(humanTeams, localCards, { random: () => 0 }))
    match = resolveCurrentItem(match, true)
    match = resolveCurrentItem(match, false)
    match = resolveCurrentItem(match, true)
    match = resolveCurrentItem(match, false)
    match = resolveCurrentItem(match, true)
    assert.equal(match.teams[0]?.correctAnswers, 3)
    assert.equal(match.teams[0]?.completedCards, 1)
    assert.equal(match.teams[0]?.position, 3)
    assert.equal(match.turnStatus, 'waiting')
    match = startCurrentTurn(match)
    for (let index = 0; index < 5; index += 1) match = resolveCurrentItem(match, false)
    match = startCurrentTurn(match)
    match = resolveCurrentItem(match, true)
    assert.equal(match.teams[0]?.correctAnswers, 4)
    assert.equal(match.teams[0]?.completedCards, 1)
  })

  it('rejects invalid starting configurations', () => {
    assert.throws(() => startMatch(humanTeams.slice(0, 1), localCards), /duas equipas/)
    assert.throws(() => startMatch(humanTeams, []), /Não existem cartas/)
  })
})
