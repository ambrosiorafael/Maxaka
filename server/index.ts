import { randomInt, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { Server as SocketServer, type Socket } from 'socket.io'
import { fileURLToPath } from 'node:url'
import { z, ZodError } from 'zod'
import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import type { PoolConnection } from 'mysql2/promise'
import { isAvatar } from '../src/game/avatars.ts'
import { awardChaosPower, beginChaosChallenge, currentTeam, DEFAULT_BOARD_LENGTH, endMatchForCardExhaustion, forfeitTeam, prepareChaosChallenge, replaceCurrentTurnCard, resolveChaosDuelItem, resolveCurrentItem, selectChaosDuelItem, selectCurrentItem, startCurrentTurn, startMatch, tickMatch, activateChaosPower, type MatchState } from '../src/game/engine.ts'
import { CHAOS_SPIN_MS, playableChaosChallenges, type ChaosChallengeId, type ChaosIntensity } from '../src/game/chaos.ts'
import { chaosHintForCardItem, forbiddenWordsForCardItem, isChaosCardApproved } from '../src/game/chaos-enrichment.ts'
import type { GameCard } from '../src/game/catalog.ts'
import type {
  Ack,
  ClientToServerEvents,
  ChatMessageView,
  MediaPeerView,
  MediaSignal,
  MatchStateView,
  PendingJoinRequestView,
  PrivateTurnView,
  RoomJoinResultView,
  RoomSessionView,
  RoomStateView,
  RoomSettingsUpdate,
  ServerToClientEvents,
} from '../src/realtime/protocol.ts'
import { config, isAllowedOrigin } from './config.ts'
import { closeDatabase, database, initializeDatabase, loadPublishedCards } from './db.ts'
import { rankTeams } from '../src/game/ranking.ts'
import { createPeerIceServers } from './media.ts'
import {
  claimRoomOwner,
  closeRoomDirectory,
  findRoomOwner,
  getInstanceId,
  getInstancePublicUrl,
  initializeRoomDirectory,
  isRoomDirectoryEnabled,
  releaseRoomOwner,
} from './roomDirectory.ts'

type ServerSocketData = {
  memberId?: string
  roomCode?: string
}

const webRoot = fileURLToPath(new URL('../../dist/', import.meta.url))
const contentTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}

async function serveWebApp(requestUrl: string | undefined, method: string | undefined, response: import('node:http').ServerResponse): Promise<void> {
  if (method !== 'GET' && method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' })
    response.end()
    return
  }

  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(requestUrl ?? '/', 'http://localhost').pathname)
  } catch {
    response.writeHead(400)
    response.end()
    return
  }

  const requestedPath = resolve(webRoot, pathname === '/' ? 'index.html' : `.${pathname}`)
  if (requestedPath !== resolve(webRoot) && !requestedPath.startsWith(`${resolve(webRoot)}${sep}`)) {
    response.writeHead(403)
    response.end()
    return
  }

  try {
    let file: Buffer
    let filePath = requestedPath
    try {
      file = await readFile(filePath)
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error
      if (extname(pathname)) {
        response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
        response.end('Ficheiro não encontrado.')
        return
      }
      filePath = resolve(webRoot, 'index.html')
      file = await readFile(filePath)
    }

    const isHtml = extname(filePath) === '.html'
    response.writeHead(200, {
      'content-type': contentTypes[extname(filePath)] ?? 'application/octet-stream',
      'cache-control': isHtml ? 'no-cache' : 'public, max-age=31536000, immutable',
    })
    response.end(method === 'HEAD' ? undefined : file)
  } catch (error) {
    console.error('Falha ao servir ficheiro da aplicação:', error)
    response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('Erro ao carregar a aplicação.')
  }
}

type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, ServerSocketData>

type OnlineMatchDeck = {
  deck: GameCard[]
  nextCardIndex: number
  usedCardIds: Set<string>
}

type RoomMember = {
  id: string
  name: string
  avatar: string
  teamId: number
  isHost: boolean
  isOnline: boolean
  socketId?: string
  sessionToken?: string
  hostDisconnectTimer?: ReturnType<typeof setTimeout>
}

type OnlineRoom = {
  id: string
  code: string
  status: 'open' | 'playing' | 'finished'
  hostId: string
  teamCount: number
  gameMode: 'classic' | 'chaos'
  chaosIntensity: ChaosIntensity
  hintsEnabled: boolean
  mediaSettings: RoomStateView['mediaSettings']
  members: RoomMember[]
  pendingJoinRequests: Map<string, PendingJoinRequest>
  mediaMembers: Map<string, { peer: MediaPeerView; socketId: string }>
  matchId?: string
  match?: MatchState
  onlineDeck?: OnlineMatchDeck
  teamDatabaseIds?: Map<number, string>
  turnDatabaseId?: string
  duelTurnDatabaseId?: string
  turnNumber: number
  giverMemberId?: string
  starterMemberId?: string
  timer?: ReturnType<typeof setInterval>
  closing: boolean
  chatRate: Map<string, number[]>
  processing: boolean
}

type AckPayload = RoomSessionView

type PendingJoinRequest = PendingJoinRequestView & {
  socket: AppSocket
  timeout: ReturnType<typeof setTimeout>
}

const nameSchema = z.string().trim().min(2).max(24).refine(
  (value) => [...value].every((character) => {
    const codePoint = character.codePointAt(0)
    return codePoint !== undefined && codePoint > 0x1f && codePoint !== 0x7f
  }),
  'O nome contém caracteres não permitidos.',
)
const avatarSchema = z.string().refine(isAvatar, 'Escolhe um avatar disponível.')
const createRoomSchema = z.object({
  name: nameSchema,
  avatar: avatarSchema,
  teamCount: z.number().int().min(2).max(5),
  gameMode: z.enum(['classic', 'chaos']).optional(),
  chaosIntensity: z.enum(['leve', 'normal', 'extremo']).optional(),
  hintsEnabled: z.boolean().optional(),
  mediaSettings: z.object({
    audioEnabled: z.boolean(),
    videoEnabled: z.boolean(),
    textChatEnabled: z.boolean(),
    mimeEnabled: z.boolean(),
  }).optional(),
})
const joinRoomSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-HJ-NP-Z2-9]{6}$/u, 'O código deve ter seis caracteres.'),
  name: nameSchema,
  avatar: avatarSchema,
  teamId: z.number().int().min(1).max(5).optional(),
})
const teamSchema = z.object({ memberId: z.string().uuid(), teamId: z.number().int().min(1).max(5) })
const joinDecisionSchema = z.object({
  requestId: z.string().uuid(),
  approved: z.boolean(),
  teamId: z.number().int().min(1).max(5).optional(),
})
const kickSchema = z.object({ memberId: z.string().uuid() })
const selectItemSchema = z.object({ itemIndex: z.number().int().min(0).max(4) })
const resolveSchema = z.object({ correct: z.boolean(), itemIndex: z.number().int().min(0).max(4) })
const chaosPowerSchema = z.object({ power: z.enum(['freeze', 'multiplier', 'extra-time', 'new-card', 'lifeline']) })
const chatSchema = z.object({ text: z.string().trim().min(1).max(300) })
const mediaSignalSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('description'),
    description: z.object({
      type: z.enum(['offer', 'answer']),
      sdp: z.string().min(1).max(200_000),
    }).strict(),
  }).strict(),
  z.object({
    type: z.literal('candidate'),
    candidate: z.object({
      candidate: z.string().max(4096),
      sdpMid: z.string().max(256).nullable().optional(),
      sdpMLineIndex: z.number().int().min(0).max(255).nullable().optional(),
      usernameFragment: z.string().max(256).nullable().optional(),
    }).strict(),
  }).strict(),
])
const mediaSignalRequestSchema = z.object({
  toMemberId: z.string().uuid(),
  signal: mediaSignalSchema,
}).strict()
const roomSettingsSchema = z.object({
  hintsEnabled: z.boolean().optional(),
  audioEnabled: z.boolean().optional(),
  videoEnabled: z.boolean().optional(),
  textChatEnabled: z.boolean().optional(),
  mimeEnabled: z.boolean().optional(),
}).strict().refine((settings) => Object.keys(settings).length > 0, 'Seleciona pelo menos uma permissão.')
const MAX_AUDIO_CALL_PARTICIPANTS = 6

const rooms = new Map<string, OnlineRoom>()
const sessions = new Map<string, { roomCode: string; memberId: string }>()
const teamColors = ['orange', 'blue', 'green', 'purple', 'pink']
const roomAlphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

const httpServer = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/health') {
    void database.query('SELECT 1').then(
      () => {
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        response.end(JSON.stringify({ status: 'ok', database: 'ok' }))
      },
      (error: unknown) => {
        console.error('Verificação de saúde: ligação MySQL indisponível:', error)
        response.writeHead(503, { 'content-type': 'application/json; charset=utf-8' })
        response.end(JSON.stringify({ status: 'error', database: 'unavailable' }))
      },
    )
    return
  }
  if (request.method === 'GET' && request.url === '/health/live') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify({ status: 'ok' }))
    return
  }
  void serveWebApp(request.url, request.method, response)
})

const io = new SocketServer<ClientToServerEvents, ServerToClientEvents, Record<string, never>, ServerSocketData>(httpServer, {
  cors: {
    origin: (requestOrigin, callback) => {
      if (!requestOrigin) return callback(null, true)
      callback(null, isAllowedOrigin(requestOrigin, config.CLIENT_ORIGIN))
    },
    methods: ['GET', 'POST'],
  },
  connectionStateRecovery: { maxDisconnectionDuration: 2 * 60 * 1000, skipMiddlewares: true },
})

class ClientError extends Error {}

class RedirectError extends ClientError {
  constructor(message: string, readonly redirectTo: string) {
    super(message)
  }
}

function validate<T>(schema: z.ZodType<T>, input: unknown): T {
  try {
    return schema.parse(input)
  } catch (error) {
    if (error instanceof ZodError) throw new ClientError(error.issues[0]?.message ?? 'Dados inválidos.')
    throw error
  }
}

function withAck<T>(ack: Ack<T>, action: () => Promise<T>): void {
  if (typeof ack !== 'function') {
    console.warn('Pedido Socket.IO recebido sem função de confirmação.')
    return
  }
  void action().then(
    (data) => ack({ ok: true, data }),
    (error: unknown) => {
      if (!(error instanceof ClientError)) console.error('Falha numa operação de sala:', error)
      ack({
        ok: false,
        error: error instanceof ClientError ? error.message : 'O servidor encontrou um erro. Tenta novamente.',
        ...(error instanceof RedirectError ? { redirectTo: error.redirectTo } : {}),
      })
    },
  )
}

function getRoom(socket: AppSocket): OnlineRoom {
  const room = socket.data.roomCode ? rooms.get(socket.data.roomCode) : undefined
  if (!room || !socket.data.memberId) throw new ClientError('Não estás numa sala.')
  const member = room.members.find((candidate) => candidate.id === socket.data.memberId)
  if (!member || member.socketId !== socket.id) throw new ClientError('A tua sessão já não está ativa nesta sala.')
  return room
}

function getMember(room: OnlineRoom, socket: AppSocket): RoomMember {
  const member = room.members.find((candidate) => candidate.id === socket.data.memberId)
  if (!member) throw new ClientError('O participante já não está nesta sala.')
  return member
}

async function withRoomLock<T>(room: OnlineRoom, action: () => Promise<T>): Promise<T> {
  if (room.processing) throw new ClientError('A sala está a processar outra ação. Tenta novamente.')
  room.processing = true
  try {
    return await action()
  } finally {
    room.processing = false
  }
}

function roomView(room: OnlineRoom): RoomStateView {
  return {
    code: room.code,
    status: room.status,
    hostId: room.hostId,
    teamCount: room.teamCount,
    gameMode: room.gameMode,
    ...(room.gameMode === 'chaos' ? { chaosIntensity: room.chaosIntensity } : {}),
    hintsEnabled: room.hintsEnabled,
    mediaSettings: { ...room.mediaSettings },
    members: room.members.map(({ id, name, avatar, teamId, isHost, isOnline }) => ({
      id, name, avatar, teamId, isHost, isOnline,
    })),
  }
}

function publishRoom(room: OnlineRoom): void {
  io.to(room.code).emit('room:state', roomView(room))
}

function syncChaosAvailability(room: OnlineRoom): void {
  const match = room.match
  if (!match?.chaos || !match.turn) return
  const onlineMembers = room.members.filter((member) => member.teamId === match.turn!.teamId && member.isOnline)
  const activeTeams = match.teams.filter((team) => team.members.length > 0 && team.position < match.boardLength)
  const choices = playableChaosChallenges.filter((challenge) =>
    (challenge !== 'mime' || room.mediaSettings.mimeEnabled)
    && (challenge !== 'sounds' || room.mediaSettings.audioEnabled)
    && (challenge !== 'switch' || onlineMembers.length >= 2)
    && (challenge !== 'duel' || activeTeams.length >= 2)
    && (challenge !== 'forbidden' || isChaosCardApproved(match.turn!.card)),
  )
  room.match = { ...match, chaos: { ...match.chaos, availableChallenges: choices } }
}

function publishJoinRequests(room: OnlineRoom): void {
  const host = room.members.find((member) => member.id === room.hostId)
  if (!host?.socketId) return
  io.to(host.socketId).emit(
    'room:join-requests',
    [...room.pendingJoinRequests.values()].map(({ id, name, avatar, teamId, requestedAt }) => ({
      id, name, avatar, teamId, requestedAt,
    })),
  )
}

function syncMatchMembers(room: OnlineRoom): void {
  if (!room.match) return
  room.match = {
    ...room.match,
    teams: room.match.teams.map((team) => ({
      ...team,
      members: room.members
        .filter((member) => member.teamId === team.id)
        .map(({ id, name, avatar }) => ({ id, name, avatar })),
    })),
  }
}

function matchView(room: OnlineRoom): MatchStateView | undefined {
  const match = room.match
  if (!match) return undefined
  const team = currentTeam(match)
  return {
    status: match.status,
    endReason: match.endReason,
    turnStatus: match.turnStatus,
    currentTeamId: team?.id ?? 0,
    currentTeamName: team?.name ?? '',
    starterId: room.starterMemberId ?? null,
    secondsLeft: match.secondsLeft,
    ...(match.chaos ? { chaos: {
      intensity: match.chaos.intensity,
      phase: match.chaos.phase,
      challenge: match.chaos.challenge,
      availableChallenges: [...match.chaos.availableChallenges],
      memorySeconds: match.chaos.memorySeconds,
      hintItemIndex: match.chaos.hintItemIndex,
      pendingWheels: { ...match.chaos.pendingWheels },
      pendingChallenges: { ...match.chaos.pendingChallenges },
      achievements: { ...match.chaos.achievements },
      completedChallenges: { ...match.chaos.completedChallenges },
      shields: { ...match.chaos.shields },
      ...(match.chaos.duel ? { duel: {
        teamIds: [...match.chaos.duel.teamIds] as [number, number],
        scores: {
          [match.chaos.duel.teamIds[0]]: match.turn?.results.filter((result) => result === 'correct').length ?? 0,
          [match.chaos.duel.teamIds[1]]: match.chaos.duel.opponentResults.filter((result) => result === 'correct').length,
        },
      } } : {}),
      ...(match.chaos.lastEvent ? { lastEvent: { ...match.chaos.lastEvent } } : {}),
      inventory: { ...match.chaos.inventory },
      activePower: match.chaos.activePower,
      powerUsed: match.chaos.powerUsed,
      frozenSeconds: match.chaos.frozenSeconds,
      clockLimit: match.chaos.clockLimit,
      ...(match.chaos.revealAt !== undefined ? { revealAt: match.chaos.revealAt } : {}),
    } } : {}),
    boardLength: match.boardLength,
    winnerTeamId: match.winnerTeamId,
    ...(match.status === 'finished' ? {
      ranking: rankTeams(match.teams, match.winnerTeamId),
      totalCorrectAnswers: match.teams.reduce((sum, entry) => sum + entry.correctAnswers, 0),
    } : {}),
    turnIndex: room.turnNumber,
    category: match.turn?.card.category ?? '',
    teams: match.teams.map((entry) => ({
      id: entry.id,
      name: entry.name,
      color: entry.color,
      position: entry.position,
      correctAnswers: entry.correctAnswers,
      completedCards: entry.completedCards,
      ...(match.chaos ? { bonusPoints: entry.bonusPoints, perfectCards: entry.perfectCards, powersUsed: entry.powersUsed, challengesCompleted: entry.challengesCompleted, duelsPlayed: entry.duelsPlayed, duelsWon: entry.duelsWon, shieldsUsed: entry.shieldsUsed } : {}),
      members: room.members
        .filter((member) => member.teamId === entry.id)
        .map(({ id, name, avatar }) => ({ id, name, avatar })),
    })),
  }
}

function publishMatch(room: OnlineRoom): void {
  const state = matchView(room)
  if (state) io.to(room.code).emit('match:state', state)
}

function getDuelGiver(room: OnlineRoom, teamId: number): RoomMember | undefined {
  const match = room.match
  const teammates = room.members.filter((member) => member.teamId === teamId)
  if (!match || teammates.length === 0) return undefined
  if (teamId === match.turn?.teamId) {
    const activeGiver = teammates.find((member) => member.id === room.giverMemberId)
    if (activeGiver) return activeGiver
  }
  const played = match.teamTurnsPlayed[teamId] ?? 0
  return teammates[played % teammates.length]
}

function broadcastPrivateTurn(room: OnlineRoom, emit = true): void {
  const match = room.match
  const team = match ? currentTeam(match) : undefined
  const turn = match?.turn
  if (!match || !team || !turn) return

  if (match.chaos?.duel) {
    const duel = match.chaos.duel
    for (const member of room.members) {
      if (!member.socketId) continue
      const side = duel.teamIds.indexOf(member.teamId)
      const isParticipant = side >= 0
      const card = side === 0 ? turn.card : side === 1 ? duel.opponentCard : undefined
      const results = side === 0 ? turn.results : side === 1 ? duel.opponentResults : undefined
      const itemIndex = side === 0 ? turn.itemIndex : side === 1 ? duel.opponentItemIndex : 0
      const giver = isParticipant ? getDuelGiver(room, member.teamId) : undefined
      const selectedItem = card?.items[itemIndex]
      const common = {
        teamId: member.teamId,
        turnIndex: room.turnNumber,
        itemIndex,
        category: card?.category ?? turn.card.category,
        starterId: giver?.id ?? null,
        canStart: false,
        ...(results ? { results: [...results] } : {}),
      }
      let privateTurn: PrivateTurnView
      if (isParticipant && member.id === giver?.id && card) {
        privateTurn = { ...common, role: 'human-gives', items: card.items.map(({ word }) => ({ word })) }
      } else if (isParticipant && room.hintsEnabled && selectedItem) {
        privateTurn = { ...common, role: 'human-guesses', item: { hint: selectedItem.hint } }
      } else {
        privateTurn = { ...common, role: 'watching' }
      }
      if (emit) io.to(member.socketId).emit('turn:private', privateTurn)
    }
    return
  }

  const teammates = room.members.filter((member) => member.teamId === team.id)
  let giver: RoomMember | undefined
  if (turn.role === 'human-gives' && teammates.length > 0) {
    const played = match.teamTurnsPlayed[team.id] ?? 0
    giver = teammates.find((member) => member.id === room.giverMemberId)
      ?? teammates[played % teammates.length]
    room.giverMemberId = giver?.id
  }

  const starter = giver
  room.starterMemberId = starter?.id

  for (const member of room.members) {
    if (!member.socketId) continue
    let privateTurn: PrivateTurnView
    const isActiveTeam = member.teamId === team.id
    const common = {
      teamId: team.id,
      turnIndex: room.turnNumber,
      itemIndex: turn.itemIndex,
      results: [...turn.results],
      category: turn.card.category,
      starterId: room.starterMemberId ?? null,
      canStart: match.turnStatus === 'waiting' && member.id === room.starterMemberId,
    }

    if (match.chaos && (match.turnStatus === 'waiting' || match.chaos.challenge === 'memory')) {
      const isGiver = isActiveTeam && member.id === giver?.id
      const hint = chaosHintForCardItem(turn.card, turn.itemIndex)
      privateTurn = { ...common, role: isGiver ? 'human-gives' : 'watching', ...(isGiver && match.chaos.phase === 'memory' ? { items: turn.card.items.map(({ word }) => ({ word })) } : {}), ...(isGiver && match.chaos.phase === 'active' ? { canUseLifeline: Boolean(hint?.trim()), ...(match.chaos.hintItemIndex === turn.itemIndex && hint ? { item: { hint } } : {}) } : {}) }
    } else if (!isActiveTeam) {
      privateTurn = {
        ...common,
        role: 'watching',
        items: turn.card.items.map(({ word }) => ({ word })),
      }
    } else if (member.id === giver?.id) {
      const hint = chaosHintForCardItem(turn.card, turn.itemIndex)
      privateTurn = {
        ...common,
        role: 'human-gives',
        items: turn.card.items.map(({ word }) => ({ word })),
        ...(match.chaos ? { canUseLifeline: Boolean(hint?.trim()), ...(match.chaos.hintItemIndex === turn.itemIndex && hint ? { item: { hint } } : {}) } : {}),
        ...(match.chaos?.challenge === 'forbidden' ? { forbiddenWords: forbiddenWordsForCardItem(turn.card, turn.itemIndex) ?? undefined } : {}),
      }
    } else if (room.hintsEnabled) {
      const selectedItem = turn.card.items[turn.itemIndex]
      privateTurn = {
        ...common,
        role: 'human-guesses',
        ...(selectedItem ? { item: { hint: selectedItem.hint } } : {}),
      }
    } else {
      privateTurn = { ...common, role: 'watching' }
    }
    if (emit) io.to(member.socketId).emit('turn:private', privateTurn)
  }
}

async function persistPositions(room: OnlineRoom): Promise<void> {
  if (!room.match || !room.teamDatabaseIds) return
  for (const team of room.match.teams) {
    const teamDatabaseId = room.teamDatabaseIds.get(team.id)
    if (!teamDatabaseId) throw new Error(`A equipa ${team.id} não tem registo de base de dados.`)
    await database.execute(
      'UPDATE teams SET board_position = ?, score = ? WHERE id = ?',
      [team.position, team.position, teamDatabaseId],
    )
  }
}

async function finishMatch(room: OnlineRoom): Promise<void> {
  const match = room.match
  const matchId = room.matchId
  const teamDatabaseIds = room.teamDatabaseIds
  if (!match || !matchId || !teamDatabaseIds || match.status !== 'finished') return

  const connection = await database.getConnection()
  try {
  await connection.beginTransaction()
  if (room.turnDatabaseId) {
    await connection.execute('UPDATE match_turns SET ended_at = CURRENT_TIMESTAMP WHERE id = ?', [room.turnDatabaseId])
  }
  if (room.duelTurnDatabaseId) {
    await connection.execute('UPDATE match_turns SET ended_at = CURRENT_TIMESTAMP WHERE id = ?', [room.duelTurnDatabaseId])
  }
  await connection.execute("UPDATE match_used_items SET usage_status = 'used' WHERE match_id = ?", [matchId])
  const orderedTeams = rankTeams(match.teams, match.winnerTeamId)
  await connection.execute(
    `UPDATE matches
        SET status = 'finished', ended_at = CURRENT_TIMESTAMP,
            winner_team_id = ?
      WHERE id = ?`,
    [match.winnerTeamId ? teamDatabaseIds.get(match.winnerTeamId) ?? null : null, matchId],
  )
  for (const team of orderedTeams) {
    const teamDatabaseId = teamDatabaseIds.get(team.id)
    if (!teamDatabaseId) throw new Error(`A equipa ${team.id} não tem registo de base de dados.`)
    await connection.execute(
      `INSERT INTO match_results (match_id, team_id, final_score, final_position, placement, correct_answers, completed_cards, bonus_points, perfect_cards, powers_used, challenges_completed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE final_score = VALUES(final_score), final_position = VALUES(final_position), placement = VALUES(placement), correct_answers = VALUES(correct_answers), completed_cards = VALUES(completed_cards), bonus_points = VALUES(bonus_points), perfect_cards = VALUES(perfect_cards), powers_used = VALUES(powers_used), challenges_completed = VALUES(challenges_completed)`,
      [matchId, teamDatabaseId, team.position, team.position, team.rank, team.correctAnswers, team.completedCards, match.chaos ? team.bonusPoints ?? 0 : null, match.chaos ? team.perfectCards ?? 0 : null, match.chaos ? team.powersUsed ?? 0 : null, match.chaos ? team.challengesCompleted ?? 0 : null],
    )
  }
  await connection.execute(
    "UPDATE rooms SET status = 'open', closed_at = NULL WHERE id = ?",
    [room.id],
  )
  await connection.commit()
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
  room.status = 'open'
  if (room.timer) clearInterval(room.timer)
}

async function reserveTurnItems(
  connection: PoolConnection,
  room: OnlineRoom,
  matchId: string,
  turnId: string,
  card: GameCard,
  playerId: string | null,
  teamId: string,
): Promise<void> {
  const [rows] = await connection.execute<Array<RowDataPacket & { id: number; content_id: string | null }>>(
    'SELECT id, content_id FROM card_items WHERE card_id = ? ORDER BY item_order',
    [card.id],
  )
  if (rows.length !== 5 || rows.some((row) => !row.content_id)) {
    throw new Error(`A carta "${card.id}" não tem cinco itens identificados no catálogo.`)
  }
  const contentIds = rows.map((row) => row.content_id!)
  if (new Set(contentIds).size !== 5 || contentIds.some((id) => !card.items.some((item) => item.id === id))) {
    throw new Error(`Os identificadores persistidos da carta "${card.id}" não correspondem ao catálogo.`)
  }

  for (const row of rows) {
    await connection.execute(
      `INSERT INTO match_used_items
         (match_id, room_id, turn_id, card_id, card_item_id, content_id, player_id, team_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [matchId, room.id, turnId, card.id, row.id, row.content_id, playerId, teamId],
    )
  }
}

async function persistTurn(room: OnlineRoom, previousTurnId?: string): Promise<void> {
  const match = room.match
  const matchId = room.matchId
  const teamDatabaseIds = room.teamDatabaseIds
  const turn = match?.turn
  const team = match ? currentTeam(match) : undefined
  if (!match || !matchId || !teamDatabaseIds || !turn || !team || match.status !== 'playing') {
    room.turnDatabaseId = undefined
    return
  }

  const connection = await database.getConnection()
  try {
    await connection.beginTransaction()
    const onlineDeck = room.onlineDeck
    let candidate: GameCard | undefined
    while (onlineDeck && onlineDeck.nextCardIndex < onlineDeck.deck.length) {
      const nextCard = onlineDeck.deck[onlineDeck.nextCardIndex++]
      if (!nextCard || onlineDeck.usedCardIds.has(nextCard.id)) continue
      onlineDeck.usedCardIds.add(nextCard.id)
      candidate = nextCard
      break
    }
    if (!candidate) {
      await connection.rollback()
      room.match = endMatchForCardExhaustion(match)
      await finishMatch(room)
      publishMatch(room)
      publishRoom(room)
      room.turnDatabaseId = undefined
      return
    }

    room.match = replaceCurrentTurnCard(match, candidate)
    syncChaosAvailability(room)
    const selectedTurn = room.match.turn
    if (!selectedTurn) throw new Error('O motor perdeu a jogada durante a atribuição da carta.')
    room.giverMemberId = undefined
    broadcastPrivateTurn(room, false)
    const teamDatabaseId = teamDatabaseIds.get(team.id)
    if (!teamDatabaseId) throw new Error(`A equipa ${team.id} não tem registo de base de dados.`)
    const turnId = randomUUID()
    const turnNumber = room.turnNumber + 1
    if (previousTurnId) {
      await connection.execute('UPDATE match_turns SET ended_at = CURRENT_TIMESTAMP WHERE id = ?', [previousTurnId])
      await connection.execute("UPDATE match_used_items SET usage_status = 'used' WHERE turn_id = ?", [previousTurnId])
    }
    if (room.duelTurnDatabaseId) {
      await connection.execute('UPDATE match_turns SET ended_at = CURRENT_TIMESTAMP WHERE id = ?', [room.duelTurnDatabaseId])
      await connection.execute("UPDATE match_used_items SET usage_status = 'used' WHERE turn_id = ?", [room.duelTurnDatabaseId])
    }
    await connection.execute(
      `INSERT INTO match_turns (id, match_id, team_id, player_id, card_id, turn_number, started_at)
       VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [
        turnId,
        matchId,
        teamDatabaseId,
        room.giverMemberId && selectedTurn.role === 'human-gives' ? room.giverMemberId : null,
        selectedTurn.card.id,
        turnNumber,
      ],
    )
    await reserveTurnItems(
      connection,
      room,
      matchId,
      turnId,
      selectedTurn.card,
      room.starterMemberId ?? null,
      teamDatabaseId,
    )
    await connection.commit()
    room.turnDatabaseId = turnId
    room.duelTurnDatabaseId = undefined
    room.turnNumber = turnNumber
    broadcastPrivateTurn(room)
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function persistResolvedItem(room: OnlineRoom, itemIndex: number, correct: boolean, cardId?: string, turnId?: string): Promise<void> {
  const resolvedCardId = cardId ?? room.match?.turn?.card.id
  const resolvedTurnId = turnId ?? room.turnDatabaseId
  if (!room.match || !resolvedTurnId) throw new Error('A ronda ativa não tem registo persistente.')
  if (!resolvedCardId) throw new Error('A carta ativa não foi encontrada.')
  const [items] = await database.execute<Array<import('mysql2').RowDataPacket & { id: number }>>(
    'SELECT id FROM card_items WHERE card_id = ? AND item_order = ?',
    [resolvedCardId, itemIndex],
  )
  const itemId = items[0]?.id
  if (!itemId) throw new Error('O item da carta não existe na base de dados.')
  await database.execute(
    'INSERT INTO turn_items (turn_id, card_item_id, is_correct) VALUES (?, ?, ?)',
    [resolvedTurnId, itemId, correct],
  )
}

async function startNextTurn(room: OnlineRoom, previousTurnId?: string): Promise<void> {
  await persistTurn(room, previousTurnId)
  publishMatch(room)
}

function associateSocket(socket: AppSocket, room: OnlineRoom, member: RoomMember): void {
  removeMediaMember(room, member.id)
  if (member.hostDisconnectTimer) clearTimeout(member.hostDisconnectTimer)
  member.hostDisconnectTimer = undefined
  member.socketId = socket.id
  member.isOnline = true
  socket.data.memberId = member.id
  socket.data.roomCode = room.code
  void socket.join(room.code)
}

function createRoomCode(): string {
  return Array.from({ length: 6 }, () => roomAlphabet[randomInt(roomAlphabet.length)]).join('')
}

async function insertMember(room: OnlineRoom, name: string, avatar: string, teamId: number, isHost = false, socket?: AppSocket): Promise<RoomMember> {
  const id = randomUUID()
  await database.execute(
    'INSERT INTO players (id, display_name, avatar_id) VALUES (?, ?, ?)',
    [id, name, avatar],
  )
  await database.execute(
    'INSERT INTO room_members (id, room_id, player_id, team_id, role) VALUES (?, ?, ?, ?, ?)',
    [randomUUID(), room.id, id, teamId, isHost ? 'host' : 'player'],
  )
  const member: RoomMember = {
    id,
    name,
    avatar,
    teamId,
    isHost,
    isOnline: Boolean(socket),
    socketId: socket?.id,
  }
  if (socket) {
    const token = randomUUID()
    member.sessionToken = token
    sessions.set(token, { roomCode: room.code, memberId: member.id })
    associateSocket(socket, room, member)
  }
  room.members.push(member)
  return member
}

async function createRoom(socket: AppSocket, rawPayload: unknown): Promise<AckPayload> {
  const payload = validate(createRoomSchema, rawPayload)
  const mediaSettings = {
    audioEnabled: payload.mediaSettings?.audioEnabled ?? true,
    videoEnabled: false,
    textChatEnabled: payload.mediaSettings?.textChatEnabled ?? true,
    mimeEnabled: payload.mediaSettings?.mimeEnabled ?? true,
  }
  const roomId = randomUUID()
  let code = createRoomCode()
  let availableCode = false
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const [existing] = await database.execute<Array<import('mysql2').RowDataPacket & { id: string }>>(
      'SELECT id FROM rooms WHERE room_code = ?',
      [code],
    )
    if (!rooms.has(code) && existing.length === 0 && await claimRoomOwner(code)) {
      availableCode = true
      break
    }
    code = createRoomCode()
  }
  if (!availableCode) throw new ClientError('Não foi possível gerar um código de sala. Tenta novamente.')

  const room: OnlineRoom = {
    id: roomId,
    code,
    status: 'open',
    hostId: '',
    teamCount: payload.teamCount,
    gameMode: payload.gameMode ?? 'classic',
    chaosIntensity: payload.chaosIntensity ?? 'normal',
    hintsEnabled: payload.hintsEnabled ?? false,
    mediaSettings,
    members: [],
    pendingJoinRequests: new Map(),
    mediaMembers: new Map(),
    turnNumber: 0,
    closing: false,
    chatRate: new Map(),
    processing: false,
  }
  const hostId = randomUUID()
  const sessionToken = randomUUID()
  const connection = await database.getConnection().catch(async (error: unknown) => {
    await releaseRoomOwner(code).catch((releaseError: unknown) => {
      console.error('Falha ao libertar a reserva Redis da sala:', releaseError)
    })
    throw error
  })
  try {
    await connection.beginTransaction()
    await connection.execute(
      'INSERT INTO players (id, display_name, avatar_id) VALUES (?, ?, ?)',
      [hostId, payload.name, payload.avatar],
    )
    await connection.execute(
      `INSERT INTO rooms (id, room_code, host_player_id, team_count, allow_audio, allow_video, allow_text_chat, allow_mime, allow_hints)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        room.id,
        room.code,
        hostId,
        room.teamCount,
        mediaSettings.audioEnabled,
        mediaSettings.videoEnabled,
        mediaSettings.textChatEnabled,
        mediaSettings.mimeEnabled,
        room.hintsEnabled,
      ],
    )
    await connection.execute(
      `INSERT INTO room_members (id, room_id, player_id, team_id, role)
       VALUES (?, ?, ?, ?, 'host')`,
      [randomUUID(), room.id, hostId, 1],
    )
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    await releaseRoomOwner(code).catch((releaseError: unknown) => {
      console.error('Falha ao libertar a reserva Redis da sala:', releaseError)
    })
    throw error
  } finally {
    connection.release()
  }
  const host: RoomMember = {
    id: hostId,
    name: payload.name,
    avatar: payload.avatar,
    teamId: 1,
    isHost: true,
    isOnline: true,
    socketId: socket.id,
    sessionToken,
  }
  room.hostId = host.id
  room.members.push(host)
  sessions.set(sessionToken, { roomCode: room.code, memberId: host.id })
  associateSocket(socket, room, host)
  rooms.set(room.code, room)
  const result = {
    room: roomView(room),
    sessionToken,
    memberId: host.id,
    ...(getInstancePublicUrl() ? { serverUrl: getInstancePublicUrl() } : {}),
  }
  publishRoom(room)
  return result
}

async function joinRoom(socket: AppSocket, rawPayload: unknown): Promise<AckPayload | { requestPending: true }> {
  const payload = validate(joinRoomSchema, rawPayload)
  let room = rooms.get(payload.code)
  if (!room && isRoomDirectoryEnabled()) {
    const owner = await findRoomOwner(payload.code)
    if (owner && owner.instanceId !== getInstanceId()) {
      if (owner.publicUrl !== getInstancePublicUrl()) {
        throw new RedirectError('A sala está noutra instância do servidor.', owner.publicUrl)
      }
      await closeStaleRoom(payload.code)
    } else if (!owner) {
      await closeStaleRoom(payload.code)
    }
    room = rooms.get(payload.code)
  }
  if (!room) throw new ClientError('Sala não encontrada ou já encerrada.')
  return withRoomLock(room, async () => {
    if (room.status === 'playing') {
      if (!room.match || room.match.status !== 'playing') throw new ClientError('Esta partida já foi encerrada.')
      if (!payload.teamId || payload.teamId > room.teamCount) throw new ClientError('Escolhe uma equipa válida para pedir entrada.')
      if (room.members.filter((member) => member.teamId === payload.teamId).length >= 6) {
        throw new ClientError('Essa equipa já tem seis participantes.')
      }
      const existingRequest = [...room.pendingJoinRequests.values()].find((request) => request.socket.id === socket.id)
      if (existingRequest) return { requestPending: true }
      if (room.pendingJoinRequests.size >= 20) throw new ClientError('A sala já tem demasiados pedidos de entrada pendentes.')

      const request: PendingJoinRequest = {
        id: randomUUID(),
        name: payload.name,
        avatar: payload.avatar,
        teamId: payload.teamId,
        requestedAt: Date.now(),
        socket,
        timeout: setTimeout(() => {
          room.pendingJoinRequests.delete(request.id)
          request.socket.emit('room:join-result', { approved: false, message: 'O pedido de entrada expirou. Pede ao anfitrião para tentar novamente.' })
          publishJoinRequests(room)
        }, 90_000),
      }
      room.pendingJoinRequests.set(request.id, request)
      const host = room.members.find((member) => member.id === room.hostId)
      if (host?.socketId) io.to(host.socketId).emit('room:join-request', {
        id: request.id,
        name: request.name,
        avatar: request.avatar,
        teamId: request.teamId,
        requestedAt: request.requestedAt,
      })
      publishJoinRequests(room)
      return { requestPending: true }
    }
    if (room.status !== 'open') throw new ClientError('Esta sala já foi encerrada.')
    const counts = Array.from({ length: room.teamCount }, (_, index) =>
      room.members.filter((member) => member.teamId === index + 1).length,
    )
    const teamIndex = payload.teamId === undefined
      ? (() => {
        const smallestAvailableTeamSize = Math.min(...counts.filter((count) => count < 6))
        return counts.findIndex((count) => count === smallestAvailableTeamSize)
      })()
      : payload.teamId - 1
    if (teamIndex < 0 || teamIndex >= room.teamCount) throw new ClientError('Essa equipa não existe nesta sala.')
    if (counts[teamIndex]! >= 6) throw new ClientError('Essa equipa já tem seis participantes.')
    const member = await insertMember(room, payload.name, payload.avatar, teamIndex + 1, false, socket)
    syncMatchMembers(room)
    const view = roomView(room)
    publishRoom(room)
    return {
      room: view,
      sessionToken: member.sessionToken ?? '',
      memberId: member.id,
      ...(getInstancePublicUrl() ? { serverUrl: getInstancePublicUrl() } : {}),
    }
  })
}

async function decideJoinRequest(socket: AppSocket, rawPayload: unknown): Promise<{ decided: true }> {
  const payload = validate(joinDecisionSchema, rawPayload)
  const room = getRoom(socket)
  return withRoomLock(room, async () => {
    const actor = getMember(room, socket)
    if (!actor.isHost) throw new ClientError('Só o anfitrião pode decidir pedidos de entrada.')
    const request = room.pendingJoinRequests.get(payload.requestId)
    if (!request) throw new ClientError('Este pedido de entrada já não está pendente.')

    if (!payload.approved) {
      room.pendingJoinRequests.delete(request.id)
      clearTimeout(request.timeout)
      request.socket.emit('room:join-result', { approved: false, message: 'O anfitrião recusou o pedido de entrada.' })
      publishJoinRequests(room)
      return { decided: true }
    }

    const activeMatch = room.status === 'playing' && room.match?.status === 'playing'
    const returnedToLobby = room.status === 'open' && room.match?.status === 'finished'
    if (!activeMatch && !returnedToLobby) {
      throw new ClientError('A partida já não está em curso.')
    }
    const teamId = payload.teamId ?? request.teamId
    if (teamId < 1 || teamId > room.teamCount) throw new ClientError('Essa equipa não existe nesta sala.')
    if (room.members.filter((member) => member.teamId === teamId).length >= 6) {
      throw new ClientError('Essa equipa já tem seis participantes.')
    }

    const member = await insertMember(room, request.name, request.avatar, teamId, false, request.socket)
    room.pendingJoinRequests.delete(request.id)
    clearTimeout(request.timeout)
    syncMatchMembers(room)
    const result: RoomJoinResultView = {
      approved: true,
      room: roomView(room),
      sessionToken: member.sessionToken ?? '',
      memberId: member.id,
      ...(getInstancePublicUrl() ? { serverUrl: getInstancePublicUrl() } : {}),
    }
    request.socket.emit('room:join-result', result)
    if (activeMatch) broadcastPrivateTurn(room)
    publishRoom(room)
    publishMatch(room)
    publishJoinRequests(room)
    return { decided: true }
  })
}

async function removeRoomMember(room: OnlineRoom, target: RoomMember, notifyTarget: boolean): Promise<void> {
  const previousTurn = room.match?.turn
  const targetSocketId = target.socketId
  const targetSocket = targetSocketId ? io.sockets.sockets.get(targetSocketId) : undefined
  if (target.hostDisconnectTimer) clearTimeout(target.hostDisconnectTimer)
  if (target.sessionToken) sessions.delete(target.sessionToken)
  removeMediaMember(room, target.id)
  target.sessionToken = undefined
  target.socketId = undefined
  target.isOnline = false
  room.members = room.members.filter((member) => member.id !== target.id)
  if (targetSocket) {
    if (notifyTarget) targetSocket.emit('room:removed', { message: 'O anfitrião retirou-te da sala.' })
    targetSocket.data.memberId = undefined
    targetSocket.data.roomCode = undefined
    await targetSocket.leave(room.code)
  }
  await database.execute('DELETE FROM players WHERE id = ?', [target.id])

  syncMatchMembers(room)
  if (room.match?.status === 'playing') {
    const emptyTeam = room.match.teams.find((team) => team.id === target.teamId && team.members.length === 0)
    if (emptyTeam) room.match = forfeitTeam(room.match, emptyTeam.id)

    if (room.match.status === 'finished') {
      if (room.timer) clearInterval(room.timer)
      room.timer = undefined
      await finishMatch(room)
    } else if (
      previousTurn
      && (room.match.turn?.teamId !== previousTurn.teamId || room.match.turn?.card.id !== previousTurn.card.id)
    ) {
      if (room.timer) clearInterval(room.timer)
      room.timer = undefined
      await persistPositions(room)
      await startNextTurn(room, room.turnDatabaseId)
    } else {
      broadcastPrivateTurn(room)
    }
    publishMatch(room)
  } else if (room.match) {
    publishMatch(room)
  }
  publishRoom(room)
}

async function closeStaleRoom(roomCode: string): Promise<void> {
  const connection = await database.getConnection()
  try {
    await connection.beginTransaction()
    const [rows] = await connection.execute<Array<import('mysql2').RowDataPacket & { id: string }>>(
      "SELECT id FROM rooms WHERE room_code = ? AND status IN ('open', 'playing') FOR UPDATE",
      [roomCode],
    )
    const roomId = rows[0]?.id
    if (!roomId) {
      await connection.commit()
      return
    }
    await connection.execute(
      "UPDATE matches SET status = 'abandoned', ended_at = CURRENT_TIMESTAMP WHERE room_id = ? AND status = 'playing'",
      [roomId],
    )
    await connection.execute(
      "UPDATE rooms SET status = 'closed', closed_at = CURRENT_TIMESTAMP WHERE id = ?",
      [roomId],
    )
    await connection.execute(
      'DELETE FROM players WHERE id IN (SELECT player_id FROM room_members WHERE room_id = ?)',
      [roomId],
    )
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function moveMember(socket: AppSocket, rawPayload: unknown): Promise<{ room: RoomStateView }> {
  const payload = validate(teamSchema, rawPayload)
  const room = getRoom(socket)
  return withRoomLock(room, async () => {
    if (room.status !== 'open') throw new ClientError('As equipas ficam bloqueadas quando a partida começa.')
    const actor = getMember(room, socket)
    const target = room.members.find((member) => member.id === payload.memberId)
    if (!target) throw new ClientError('Participante não encontrado.')
    if (!actor.isHost && actor.id !== target.id) throw new ClientError('Só o anfitrião pode alterar a equipa de outra pessoa.')
    if (payload.teamId > room.teamCount) throw new ClientError('Essa equipa não existe nesta sala.')
    if (target.teamId === payload.teamId) return { room: roomView(room) }
    const count = room.members.filter((member) => member.teamId === payload.teamId).length
    if (count >= 6) throw new ClientError('Essa equipa já tem seis participantes.')
    await database.execute('UPDATE room_members SET team_id = ? WHERE room_id = ? AND player_id = ?', [payload.teamId, room.id, target.id])
    target.teamId = payload.teamId
    publishRoom(room)
    return { room: roomView(room) }
  })
}

async function kickMember(socket: AppSocket, rawPayload: unknown): Promise<{ removed: true }> {
  const payload = validate(kickSchema, rawPayload)
  const room = getRoom(socket)
  return withRoomLock(room, async () => {
    const actor = getMember(room, socket)
    if (!actor.isHost) throw new ClientError('Só o anfitrião pode retirar participantes da sala.')
    const target = room.members.find((member) => member.id === payload.memberId)
    if (!target) throw new ClientError('Participante não encontrado.')
    if (target.isHost || target.id === actor.id) throw new ClientError('O anfitrião não pode retirar-se desta forma.')
    await removeRoomMember(room, target, true)
    return { removed: true }
  })
}

async function withMatchPreparation<T>(room: OnlineRoom, action: () => Promise<T>): Promise<T> {
  io.to(room.code).emit('match:preparing', { active: true })
  try {
    return await action()
  } finally {
    io.to(room.code).emit('match:preparing', { active: false })
  }
}

async function startOnlineMatch(socket: AppSocket): Promise<{ started: true }> {
  const room = getRoom(socket)
  return withRoomLock(room, async () => {
    const actor = getMember(room, socket)
    if (!actor.isHost) throw new ClientError('Só o anfitrião pode iniciar a partida.')
    if (room.status !== 'open') throw new ClientError('A partida já começou.')

    const teams = Array.from({ length: room.teamCount }, (_, index) => {
      const id = index + 1
      return {
        id,
        name: `Equipa ${id}`,
        color: teamColors[index],
        members: room.members.filter((member) => member.teamId === id).map(({ id: memberId, name, avatar }) => ({
          id: memberId, name, avatar,
        })),
      }
    })
    const invalidTeam = teams.find((team) => team.members.length < 2 || team.members.length > 6)
    if (invalidTeam) throw new ClientError(`${invalidTeam.name} precisa de ter entre 2 e 6 participantes.`)
    return withMatchPreparation(room, async () => {
    const cards = await loadPublishedCards()
    const requiredCardCount = room.teamCount * DEFAULT_BOARD_LENGTH
    if (cards.length < requiredCardCount) {
      throw new ClientError(`O baralho tem ${cards.length} cartas sem repetição; são necessárias ${requiredCardCount} para esta partida.`)
    }
    const matchId = randomUUID()
    const teamDatabaseIds = new Map<number, string>()
    const turnDatabaseId = randomUUID()
    let match: MatchState | undefined
    let firstGiver: RoomMember | undefined
    const connection = await database.getConnection()
    try {
      await connection.beginTransaction()
      match = startMatch(teams, cards, room.gameMode === 'chaos' ? { chaos: { intensity: room.chaosIntensity, availableChallenges: playableChaosChallenges.filter((challenge) => (challenge !== 'mime' || room.mediaSettings.mimeEnabled) && (challenge !== 'sounds' || room.mediaSettings.audioEnabled)) } } : {})
      const firstTeam = currentTeam(match)
      const firstTurn = match.turn
      if (!firstTeam || !firstTurn) throw new Error('O motor não criou a primeira ronda.')
      firstGiver = firstTurn.role === 'human-gives'
        ? room.members.find((member) => member.teamId === firstTeam.id)
        : undefined
      const firstRecipient = firstGiver
        ?? room.members.find((member) => member.teamId === firstTeam.id)
        ?? room.members.find((member) => member.id === room.hostId)
        ?? room.members[0]

      await connection.execute(
        'INSERT INTO matches (id, room_id, mode, status, game_variant, chaos_intensity) VALUES (?, ?, ?, ?, ?, ?)',
        [matchId, room.id, 'online', 'playing', room.gameMode, room.gameMode === 'chaos' ? room.chaosIntensity : null],
      )
      for (const team of match.teams) {
        const teamDatabaseId = randomUUID()
        teamDatabaseIds.set(team.id, teamDatabaseId)
        await connection.execute(
          `INSERT INTO teams (id, match_id, team_number, name, color)
           VALUES (?, ?, ?, ?, ?)`,
          [teamDatabaseId, matchId, team.id, team.name, team.color],
        )
      }
      const firstTeamDatabaseId = teamDatabaseIds.get(firstTeam.id)
      if (!firstTeamDatabaseId) throw new Error('A primeira equipa não tem registo de base de dados.')
      await connection.execute("UPDATE rooms SET status = 'playing', started_at = CURRENT_TIMESTAMP WHERE id = ?", [room.id])
      await connection.execute(
        `INSERT INTO match_turns (id, match_id, team_id, player_id, card_id, turn_number)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [turnDatabaseId, matchId, firstTeamDatabaseId, firstGiver?.id ?? null, firstTurn.card.id, 1],
      )
      await reserveTurnItems(connection, room, matchId, turnDatabaseId, firstTurn.card, firstRecipient?.id ?? null, firstTeamDatabaseId)
      await connection.commit()
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }

    if (!match) throw new Error('A partida não foi preparada.')
    const initialCardId = match.turn?.card.id
    if (!initialCardId) throw new Error('O baralho não atribuiu a primeira carta.')
    room.match = match
    syncChaosAvailability(room)
    room.onlineDeck = {
      deck: [...match.deck],
      nextCardIndex: 1,
      usedCardIds: new Set([initialCardId]),
    }
    room.matchId = matchId
    room.teamDatabaseIds = teamDatabaseIds
    room.status = 'playing'
    room.turnDatabaseId = turnDatabaseId
    room.turnNumber = 1
    room.giverMemberId = firstGiver?.id
    broadcastPrivateTurn(room)
    publishRoom(room)
    publishMatch(room)
    return { started: true }
    })
  })
}

async function startOnlineTurn(socket: AppSocket): Promise<{ started: true }> {
  const room = getRoom(socket)
  return withRoomLock(room, async () => {
    const member = getMember(room, socket)
    const match = room.match
    if (!match || match.status !== 'playing' || !match.turn) throw new ClientError('Não há uma jogada à espera de começar.')
    if (match.turnStatus !== 'waiting') throw new ClientError('Esta jogada já foi iniciada.')
    if (!room.starterMemberId || member.id !== room.starterMemberId) {
      throw new ClientError('Ainda não és responsável por iniciar esta jogada.')
    }

    if (match.chaos?.phase === 'instructions' && (match.chaos.revealAt ?? 0) > Date.now()) throw new ClientError('Aguarda o resultado da roleta.')
    if (match.chaos?.phase === 'ready' && (match.chaos.pendingWheels[match.turn.teamId] ?? 0) > 0) throw new ClientError('Esta equipa precisa de girar a roleta conquistada.')
    if (match.chaos?.phase === 'ready' && (match.chaos.pendingChallenges[match.turn.teamId]?.length ?? 0) > 0) throw new ClientError('Esta equipa precisa de iniciar o desafio conquistado.')

    if (!room.turnDatabaseId) throw new Error('A jogada à espera não tem registo persistente.')
    const nextMatch = match.chaos?.phase === 'instructions' ? beginChaosChallenge(match) : startCurrentTurn(match)
    const connection = await database.getConnection()
    let duelTurnId: string | undefined
    try {
      await connection.beginTransaction()
      const [updatedTurn] = await connection.execute<ResultSetHeader>(
        'UPDATE match_turns SET started_at = CURRENT_TIMESTAMP WHERE id = ? AND started_at IS NULL',
        [room.turnDatabaseId],
      )
      if (updatedTurn.affectedRows !== 1) throw new Error('O registo da jogada não estava à espera do início.')
      const duel = nextMatch.chaos?.duel
      if (duel) {
        const opponentTeamDatabaseId = room.teamDatabaseIds?.get(duel.teamIds[1])
        const opponentTeam = nextMatch.teams.find((entry) => entry.id === duel.teamIds[1])
        if (!room.matchId || !opponentTeamDatabaseId || !opponentTeam) throw new Error('A equipa adversária do duelo não tem registo persistente.')
        duelTurnId = randomUUID()
        await connection.execute(
          `INSERT INTO match_turns (id, match_id, team_id, player_id, card_id, turn_number)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [duelTurnId, room.matchId, opponentTeamDatabaseId, getDuelGiver(room, duel.teamIds[1])?.id ?? null, duel.opponentCard.id, room.turnNumber + 1],
        )
        await reserveTurnItems(connection, room, room.matchId, duelTurnId, duel.opponentCard, getDuelGiver(room, duel.teamIds[1])?.id ?? null, opponentTeamDatabaseId)
      }
      await connection.commit()
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
    room.match = nextMatch
    if (duelTurnId && nextMatch.chaos?.duel) {
      room.duelTurnDatabaseId = duelTurnId
      room.turnNumber += 1
      room.onlineDeck?.usedCardIds.add(nextMatch.chaos.duel.opponentCard.id)
    }
    broadcastPrivateTurn(room)
    publishMatch(room)
    room.timer = setInterval(() => {
      void tickRoom(room).catch((error: unknown) => console.error('Falha ao atualizar a ronda:', error))
    }, 1000)
    return { started: true }
  })
}

async function spinChaosChallenge(socket: AppSocket, forced?: ChaosChallengeId): Promise<{ selected: ChaosChallengeId }> {
  const room = getRoom(socket)
  return withRoomLock(room, async () => {
    const member = getMember(room, socket)
    const match = room.match
    if (!match?.chaos || match.status !== 'playing' || match.turnStatus !== 'waiting' || match.chaos.phase !== 'ready') {
      throw new ClientError('A roleta não está disponível nesta fase.')
    }
    if (member.id !== room.starterMemberId) throw new ClientError('Só o jogador responsável pode girar a roleta.')
    const eligibleMembers = room.members.filter((entry) => entry.teamId === match.turn?.teamId && entry.isOnline)
    const activeTeams = match.teams.filter((team) => team.members.length > 0 && team.position < match.boardLength)
    const choices = playableChaosChallenges.filter((challenge) => (challenge !== 'mime' || room.mediaSettings.mimeEnabled) && (challenge !== 'sounds' || room.mediaSettings.audioEnabled) && (challenge !== 'switch' || eligibleMembers.length >= 2) && (challenge !== 'duel' || activeTeams.length >= 2) && (challenge !== 'forbidden' || Boolean(match.turn && isChaosCardApproved(match.turn.card))))
    if (!choices.length) throw new ClientError('Não existem desafios disponíveis nesta sala.')
    if (forced && !choices.includes(forced as (typeof playableChaosChallenges)[number])) throw new ClientError('Este desafio não está disponível nesta sala.')
    const selected = forced ?? choices[randomInt(choices.length)]!
    room.match = prepareChaosChallenge({ ...match, chaos: { ...match.chaos, availableChallenges: choices } }, selected)
    if (room.match.chaos) room.match = { ...room.match, chaos: { ...room.match.chaos, revealAt: Date.now() + CHAOS_SPIN_MS } }
    if (selected === 'switch') {
      const previous = eligibleMembers.findIndex((entry) => entry.id === room.giverMemberId)
      room.giverMemberId = eligibleMembers[(previous + 1) % eligibleMembers.length]?.id
    }
    broadcastPrivateTurn(room)
    publishMatch(room)
    return { selected }
  })
}

async function useOnlineChaosPower(socket: AppSocket, rawPayload: unknown): Promise<{ used: true }> {
  const { power } = validate(chaosPowerSchema, rawPayload)
  const room = getRoom(socket)
  return withRoomLock(room, async () => {
    const member = getMember(room, socket)
    const match = room.match
    if (!match || member.id !== room.giverMemberId || member.teamId !== match.turn?.teamId) throw new ClientError('Só o jogador responsável pela equipa ativa pode usar um poder.')
    if (power === 'new-card') {
      const deck = room.onlineDeck
      const matchId = room.matchId
      const turnId = room.turnDatabaseId
      const teamDatabaseId = room.teamDatabaseIds?.get(member.teamId)
      if (!deck || !matchId || !turnId || !teamDatabaseId || !match.turn) throw new ClientError('Não é possível substituir a carta nesta fase.')
      let index = deck.nextCardIndex
      while (index < deck.deck.length && (deck.usedCardIds.has(deck.deck[index]!.id) || match.deck.findIndex((card) => card.id === deck.deck[index]!.id) < match.nextCardIndex)) index += 1
      const replacement = deck.deck[index]
      if (!replacement) throw new ClientError('Não há outra carta disponível para esta partida.')
      const next = activateChaosPower(match, member.teamId, power, replacement)
      if (next === match) throw new ClientError('Este poder não está disponível nesta fase.')
      const connection = await database.getConnection()
      try {
        await connection.beginTransaction()
        const [updated] = await connection.execute<ResultSetHeader>('UPDATE match_turns SET card_id = ? WHERE id = ? AND card_id = ? AND started_at IS NULL', [replacement.id, turnId, match.turn.card.id])
        if (updated.affectedRows !== 1) throw new Error('A carta já não pode ser trocada.')
        await connection.execute("UPDATE match_used_items SET usage_status = 'used' WHERE turn_id = ? AND card_id = ?", [turnId, match.turn.card.id])
        await reserveTurnItems(connection, room, matchId, turnId, replacement, member.id, teamDatabaseId)
        await connection.commit()
      } catch (error) {
        await connection.rollback()
        throw error
      } finally { connection.release() }
      deck.nextCardIndex = index + 1
      deck.usedCardIds.add(replacement.id)
      room.match = next
      syncChaosAvailability(room)
      broadcastPrivateTurn(room)
      publishMatch(room)
      return { used: true }
    }
    const next = activateChaosPower(match, member.teamId, power)
    if (next === match) throw new ClientError('Este poder não está disponível nesta fase.')
    room.match = next
    broadcastPrivateTurn(room)
    publishMatch(room)
    return { used: true }
  })
}

async function testAwardChaosPower(socket: AppSocket, rawPayload: unknown): Promise<{ awarded: true }> {
  if (process.env.MAXAKA_ENABLE_CHAOS_DEV !== 'true' || process.env.NODE_ENV === 'production') throw new ClientError('Teste de poder indisponível.')
  const { power } = validate(chaosPowerSchema, rawPayload)
  const room = getRoom(socket)
  return withRoomLock(room, async () => {
    const member = getMember(room, socket)
    if (!member.isHost || !room.match?.turn) throw new ClientError('Só o anfitrião pode preparar um teste de poder.')
    const next = awardChaosPower(room.match, room.match.turn.teamId, power)
    if (next === room.match) throw new ClientError('O inventário está cheio ou a partida não está ativa.')
    room.match = next
    publishMatch(room)
    return { awarded: true }
  })
}

async function tickRoom(room: OnlineRoom): Promise<void> {
  if (room.processing) return
  room.processing = true
  try {
  const current = room.match
  if (!current || current.status !== 'playing') return
  const next = tickMatch(current)
  if (next === current) return
  room.match = next
  if (next.status === 'finished') {
    await finishMatch(room)
    publishMatch(room)
    publishRoom(room)
    if (current.secondsLeft <= 1 && current.turnStatus === 'active') io.to(room.code).emit('turn:time-expired')
    return
  }
  if (current.chaos?.phase === 'memory' && next.chaos?.phase === 'active') broadcastPrivateTurn(room)
  if (next.turn !== current.turn) {
    if (room.timer) clearInterval(room.timer)
    room.timer = undefined
    const previousTurnId = room.turnDatabaseId
    await persistPositions(room)
    await startNextTurn(room, previousTurnId)
    if (current.secondsLeft <= 1 && current.turnStatus === 'active') io.to(room.code).emit('turn:time-expired')
  } else {
    publishMatch(room)
  }
  } finally {
    room.processing = false
  }
}

async function resolveOnlineItem(socket: AppSocket, rawPayload: unknown): Promise<{ resolved: true }> {
  const payload = validate(resolveSchema, rawPayload)
  const room = getRoom(socket)
  return withRoomLock(room, async () => {
    const member = getMember(room, socket)
    const match = room.match
    const turn = match?.turn
    const team = match ? currentTeam(match) : undefined
    if (!match || match.status !== 'playing' || !turn || !team) throw new ClientError('Não há uma ronda ativa.')
    if (match.turnStatus !== 'active') throw new ClientError('Aguarda o jogador responsável iniciar a jogada.')
    if (match.chaos?.duel) {
      const duel = match.chaos.duel
      if (!duel.teamIds.includes(member.teamId)) throw new ClientError('Só as equipas do duelo podem responder.')
      if (getDuelGiver(room, member.teamId)?.id !== member.id) throw new ClientError('Só quem recebeu a carta pode confirmar o acerto.')
      const isInitiator = duel.teamIds[0] === member.teamId
      const card = isInitiator ? turn.card : duel.opponentCard
      const turnId = isInitiator ? room.turnDatabaseId : room.duelTurnDatabaseId
      if (!turnId) throw new Error('O lado do duelo não tem registo persistente.')
      const next = resolveChaosDuelItem(match, member.teamId, payload.correct, payload.itemIndex)
      if (next === match) throw new ClientError('Esse item já foi respondido ou não pertence à equipa.')
      await persistResolvedItem(room, payload.itemIndex, payload.correct, card.id, turnId)
      room.match = next
      await persistPositions(room)
      if (next.status === 'finished') {
        await finishMatch(room)
        publishMatch(room)
        publishRoom(room)
      } else if (next.chaos?.duel) {
        broadcastPrivateTurn(room)
        publishMatch(room)
      } else {
        if (room.timer) clearInterval(room.timer)
        room.timer = undefined
        await startNextTurn(room, room.turnDatabaseId)
      }
      return { resolved: true }
    }
    if (member.teamId !== team.id) throw new ClientError('Só a equipa ativa pode responder.')
    if (turn.role === 'human-gives' && room.giverMemberId !== member.id) throw new ClientError('Só quem recebeu a carta pode confirmar o acerto.')

    const itemIndex = payload.itemIndex
    await persistResolvedItem(room, itemIndex, payload.correct)
    const next = resolveCurrentItem(match, payload.correct, itemIndex)
    room.match = next
    await persistPositions(room)
    if (next.status === 'finished') {
      await finishMatch(room)
      publishMatch(room)
      publishRoom(room)
      return { resolved: true }
    }
    if (next.turn?.teamId !== turn.teamId || next.turn?.card.id !== turn.card.id) {
      if (room.timer) clearInterval(room.timer)
      room.timer = undefined
      await startNextTurn(room, room.turnDatabaseId)
    } else {
      broadcastPrivateTurn(room)
      publishMatch(room)
    }
    return { resolved: true }
  })
}

async function selectOnlineItem(socket: AppSocket, rawPayload: unknown): Promise<{ selected: true }> {
  const payload = validate(selectItemSchema, rawPayload)
  const room = getRoom(socket)
  return withRoomLock(room, async () => {
    const member = getMember(room, socket)
    const match = room.match
    const turn = match?.turn
    const team = match ? currentTeam(match) : undefined
    if (!match || match.status !== 'playing' || !turn || !team) throw new ClientError('Não há uma ronda ativa.')
    if (match.turnStatus !== 'active') throw new ClientError('Aguarda o início da jogada.')
    if (match.chaos?.duel) {
      if (!match.chaos.duel.teamIds.includes(member.teamId) || getDuelGiver(room, member.teamId)?.id !== member.id) {
        throw new ClientError('Só quem recebeu a carta numa equipa do duelo pode selecionar um item.')
      }
      const next = selectChaosDuelItem(match, member.teamId, payload.itemIndex)
      if (next === match) throw new ClientError('Esse item já foi respondido.')
      room.match = next
      broadcastPrivateTurn(room)
      publishMatch(room)
      return { selected: true }
    }
    if (member.teamId !== team.id || room.giverMemberId !== member.id) {
      throw new ClientError('Só a pessoa que recebeu a carta pode selecionar um item.')
    }
    if (turn.results[payload.itemIndex] !== 'pending') throw new ClientError('Esse item já foi respondido.')
    room.match = selectCurrentItem(match, payload.itemIndex)
    broadcastPrivateTurn(room)
    publishMatch(room)
    return { selected: true }
  })
}

function attachSession(socket: AppSocket): void {
  const rawToken = socket.handshake.auth?.sessionToken
  if (typeof rawToken !== 'string') return
  const session = sessions.get(rawToken)
  const room = session ? rooms.get(session.roomCode) : undefined
  const member = room?.members.find((candidate) => candidate.id === session?.memberId)
  if (!room || !member || room.status === 'finished') {
    socket.emit('room:closed', { message: 'A sala já não está ativa. Cria uma nova sala ou entra novamente com um código válido.' })
    return
  }
  associateSocket(socket, room, member)
  publishRoom(room)
  if (member.isHost) publishJoinRequests(room)
  if (room.match) {
    publishMatch(room)
    broadcastPrivateTurn(room)
  }
}

function mediaPeer(member: RoomMember): MediaPeerView {
  return { memberId: member.id, memberName: member.name, memberAvatar: member.avatar }
}

function joinMedia(socket: AppSocket): { peers: MediaPeerView[]; iceServers: ReturnType<typeof createPeerIceServers> } {
  const room = getRoom(socket)
  if (room.status === 'finished') throw new ClientError('A sala já foi encerrada.')
  if (!room.mediaSettings.audioEnabled) throw new ClientError('O anfitrião desativou o áudio nesta sala.')
  const member = getMember(room, socket)
  const wasJoined = room.mediaMembers.has(member.id)
  if (!wasJoined && room.mediaMembers.size >= MAX_AUDIO_CALL_PARTICIPANTS) {
    throw new ClientError(`A chamada de áudio P2P suporta até ${MAX_AUDIO_CALL_PARTICIPANTS} participantes por sala.`)
  }
  const peers = [...room.mediaMembers.values()]
    .filter((entry) => entry.peer.memberId !== member.id)
    .map((entry) => entry.peer)
  room.mediaMembers.set(member.id, { peer: mediaPeer(member), socketId: socket.id })
  if (!wasJoined) socket.to(room.code).emit('media:peer-joined', mediaPeer(member))
  return {
    peers,
    iceServers: createPeerIceServers(config.MEDIA_TURN_URLS, config.MEDIA_TURN_SHARED_SECRET),
  }
}

function sendMediaSignal(socket: AppSocket, payload: { toMemberId: string; signal: MediaSignal }): { sent: true } {
  const room = getRoom(socket)
  if (room.status === 'finished') throw new ClientError('A sala já foi encerrada.')
  if (!room.mediaSettings.audioEnabled) throw new ClientError('O anfitrião desativou o áudio nesta sala.')
  const sender = getMember(room, socket)
  if (!room.mediaMembers.has(sender.id)) throw new ClientError('Entra na chamada antes de enviar sinalização.')
  const recipient = room.mediaMembers.get(payload.toMemberId)
  if (!recipient || recipient.peer.memberId === sender.id) throw new ClientError('O participante já não está na chamada.')
  io.to(recipient.socketId).emit('media:signal', { from: mediaPeer(sender), signal: payload.signal })
  return { sent: true }
}

function leaveMedia(socket: AppSocket): { left: true } {
  const room = getRoom(socket)
  const member = getMember(room, socket)
  removeMediaMember(room, member.id)
  return { left: true }
}

function removeMediaMember(room: OnlineRoom, memberId: string): void {
  if (room.mediaMembers.delete(memberId)) io.to(room.code).emit('media:peer-left', { memberId })
}

function closeRoomAudio(room: OnlineRoom): void {
  if (room.mediaMembers.size === 0) return
  room.mediaMembers.clear()
  io.to(room.code).emit('media:closed')
}

async function updateRoomSettings(
  socket: AppSocket,
  payload: RoomSettingsUpdate,
): Promise<{ room: RoomStateView }> {
  const settings = validate(roomSettingsSchema, payload)
  const room = getRoom(socket)
  return withRoomLock(room, async () => {
    const actor = getMember(room, socket)
    if (!actor.isHost) throw new ClientError('Só o anfitrião pode alterar as permissões da sala.')
    if (room.status !== 'open') throw new ClientError('As permissões ficam bloqueadas quando a partida começa.')
    if (settings.videoEnabled) throw new ClientError('Esta versão da sala suporta apenas chamadas de áudio.')
    const nextSettings = { ...room.mediaSettings, ...settings, videoEnabled: false }
    await database.execute(
      `UPDATE rooms
          SET allow_audio = ?, allow_video = ?, allow_text_chat = ?, allow_mime = ?, allow_hints = ?
        WHERE id = ?`,
      [
        nextSettings.audioEnabled,
        nextSettings.videoEnabled,
        nextSettings.textChatEnabled,
        nextSettings.mimeEnabled,
        settings.hintsEnabled ?? room.hintsEnabled,
        room.id,
      ],
    )
    if (room.mediaSettings.audioEnabled && !nextSettings.audioEnabled) closeRoomAudio(room)
    room.mediaSettings = nextSettings
    room.hintsEnabled = settings.hintsEnabled ?? room.hintsEnabled
    publishRoom(room)
    return { room: roomView(room) }
  })
}

async function leaveRoom(socket: AppSocket): Promise<{ left: true }> {
  const room = getRoom(socket)
  return withRoomLock(room, async () => {
    const member = getMember(room, socket)
    if (member.isHost) {
      await closeRoom(room, 'O anfitrião encerrou a sala. A partida terminou e todos os jogadores foram retirados da sala.')
      socket.data.memberId = undefined
      socket.data.roomCode = undefined
      await socket.leave(room.code)
      return { left: true }
    }
    await removeRoomMember(room, member, false)
    return { left: true }
  })
}

async function closeRoom(room: OnlineRoom, message: string): Promise<void> {
  if (room.closing) return
  room.closing = true
  room.status = 'finished'
  if (room.timer) clearInterval(room.timer)
  for (const request of room.pendingJoinRequests.values()) {
    clearTimeout(request.timeout)
    request.socket.emit('room:join-result', { approved: false, message })
  }
  room.pendingJoinRequests.clear()
  io.to(room.code).emit('room:closed', { message })

  const connection = await database.getConnection()
  try {
    await connection.beginTransaction()
    await connection.execute(
      "UPDATE matches SET status = 'abandoned', ended_at = CURRENT_TIMESTAMP WHERE room_id = ? AND status = 'playing'",
      [room.id],
    )
    await connection.execute(
      "UPDATE rooms SET status = 'closed', closed_at = CURRENT_TIMESTAMP WHERE id = ?",
      [room.id],
    )
    for (const member of room.members) {
      await connection.execute('DELETE FROM players WHERE id = ?', [member.id])
    }
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    room.closing = false
    throw error
  } finally {
    connection.release()
  }

  closeRoomAudio(room)
  for (const member of room.members) {
    if (member.hostDisconnectTimer) clearTimeout(member.hostDisconnectTimer)
    if (member.sessionToken) sessions.delete(member.sessionToken)
    const memberSocket = member.socketId ? io.sockets.sockets.get(member.socketId) : undefined
    if (memberSocket) {
      memberSocket.data.memberId = undefined
      memberSocket.data.roomCode = undefined
    }
    member.sessionToken = undefined
    member.socketId = undefined
    member.isOnline = false
  }
  const connectedSockets = await io.in(room.code).fetchSockets()
  await Promise.all(connectedSockets.map((connectedSocket) => connectedSocket.leave(room.code)))
  rooms.delete(room.code)
  await releaseRoomOwner(room.code).catch((error: unknown) => {
    console.error('Falha ao libertar a sala no Redis:', error)
  })
}

function sendChat(socket: AppSocket, rawPayload: unknown): { sent: true } {
  const payload = validate(chatSchema, rawPayload)
  const room = getRoom(socket)
  if (!room.mediaSettings.textChatEnabled) throw new ClientError('O anfitrião desativou o chat de texto nesta sala.')
  if (room.status === 'finished') throw new ClientError('O chat desta sala já foi encerrado.')
  const sender = getMember(room, socket)
  const now = Date.now()
  const recent = (room.chatRate.get(sender.id) ?? []).filter((sentAt) => now - sentAt < 10_000)
  if (recent.length >= 5) throw new ClientError('Estás a enviar mensagens demasiado depressa. Espera um momento.')
  recent.push(now)
  room.chatRate.set(sender.id, recent)
  const message: ChatMessageView = {
    id: randomUUID(),
    senderId: sender.id,
    senderName: sender.name,
    senderAvatar: sender.avatar,
    text: payload.text,
    sentAt: new Date(now).toISOString(),
  }
  io.to(room.code).emit('chat:message', message)
  return { sent: true }
}

io.on('connection', (socket) => {
  attachSession(socket)

  socket.on('room:create', (payload, ack) => withAck(ack, () => createRoom(socket, payload)))
  socket.on('room:join', (payload, ack) => withAck(ack, () => joinRoom(socket, payload)))
  socket.on('room:join:decide', (payload, ack) => withAck(ack, () => decideJoinRequest(socket, payload)))
  socket.on('room:team', (payload, ack) => withAck(ack, () => moveMember(socket, payload)))
  socket.on('room:kick', (payload, ack) => withAck(ack, () => kickMember(socket, payload)))
  socket.on('room:leave', (ack) => withAck(ack, () => leaveRoom(socket)))
  socket.on('match:start', (ack) => withAck(ack, () => startOnlineMatch(socket)))
  socket.on('turn:start', (ack) => withAck(ack, () => startOnlineTurn(socket)))
  socket.on('chaos:spin', (ack) => withAck(ack, () => spinChaosChallenge(socket)))
  socket.on('chaos:test-select', (payload, ack) => withAck(ack, () => {
    if (process.env.MAXAKA_ENABLE_CHAOS_DEV !== 'true' || process.env.NODE_ENV === 'production') throw new ClientError('Teste de desafio indisponível.')
    const parsed = validate(z.object({ challenge: z.enum(playableChaosChallenges) }), payload)
    return spinChaosChallenge(socket, parsed.challenge)
  }))
  socket.on('chaos:use-power', (payload, ack) => withAck(ack, () => useOnlineChaosPower(socket, payload)))
  socket.on('chaos:test-award', (payload, ack) => withAck(ack, () => testAwardChaosPower(socket, payload)))
  socket.on('match:select-item', (payload, ack) => withAck(ack, () => selectOnlineItem(socket, payload)))
  socket.on('match:resolve', (payload, ack) => withAck(ack, () => resolveOnlineItem(socket, payload)))
  socket.on('chat:send', (payload, ack) => withAck(ack, async () => sendChat(socket, payload)))
  socket.on('media:join', (ack) => withAck(ack, async () => joinMedia(socket)))
  socket.on('media:signal', (payload, ack) => withAck(ack, async () => sendMediaSignal(socket, validate(mediaSignalRequestSchema, payload))))
  socket.on('media:leave', (ack) => withAck(ack, async () => leaveMedia(socket)))
  socket.on('room:settings', (payload, ack) => withAck(ack, () => updateRoomSettings(socket, payload)))
  socket.on('disconnect', () => {
    void disconnectSocket(socket).catch((error: unknown) => console.error('Falha ao atualizar uma desconexão:', error))
  })
})

async function disconnectSocket(socket: AppSocket): Promise<void> {
  for (const room of rooms.values()) {
    for (const request of room.pendingJoinRequests.values()) {
      if (request.socket.id !== socket.id) continue
      clearTimeout(request.timeout)
      room.pendingJoinRequests.delete(request.id)
      publishJoinRequests(room)
    }
  }
  const room = socket.data.roomCode ? rooms.get(socket.data.roomCode) : undefined
  const member = room?.members.find((candidate) => candidate.id === socket.data.memberId)
  if (!room || !member || member.socketId !== socket.id) return
  removeMediaMember(room, member.id)
  member.isOnline = false
  member.socketId = undefined
  if (member.isHost) {
    member.hostDisconnectTimer = setTimeout(() => {
      if (member.isOnline || room.status === 'finished') return
      void closeRoom(room, 'A sala foi encerrada porque o anfitrião não voltou a ligar-se.').catch((error: unknown) => {
        console.error('Falha ao encerrar a sala após a desconexão do anfitrião:', error)
      })
    }, config.HOST_RECONNECT_GRACE_MS)
  }
  publishRoom(room)
}

async function main(): Promise<void> {
  await initializeDatabase()
  await initializeRoomDirectory(io)
  httpServer.listen(config.PORT, '0.0.0.0', () => {
    console.info(`MAXAKA server ativo em 0.0.0.0:${config.PORT}.`)
  })
  const shutdown = async (): Promise<void> => {
    for (const room of [...rooms.values()]) {
      if (room.timer) clearInterval(room.timer)
      for (const member of room.members) {
        if (member.hostDisconnectTimer) clearTimeout(member.hostDisconnectTimer)
      }
      await closeRoom(room, 'O servidor foi reiniciado. Cria uma nova sala para continuar a jogar.')
    }
    io.close()
    await closeRoomDirectory()
    await closeDatabase()
  }
  process.once('SIGINT', () => { void shutdown() })
  process.once('SIGTERM', () => { void shutdown() })
}

void main().catch(async (error: unknown) => {
  console.error('O servidor MAXAKA não conseguiu iniciar:', error)
  await closeRoomDirectory()
  await closeDatabase()
  process.exitCode = 1
})
