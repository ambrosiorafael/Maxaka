import type { GameItem } from '../game/catalog.ts'
import type { RankingEntry } from '../game/ranking.ts'
import type { ChaosAchievementId, ChaosChallengeId, ChaosIntensity, ChaosPowerId } from '../game/chaos.ts'

export type AckResult<T> = { ok: true; data: T } | { ok: false; error: string; redirectTo?: string }
export type Ack<T> = (result: AckResult<T>) => void

export type RoomMemberView = {
  id: string
  name: string
  avatar: string
  teamId: number
  isHost: boolean
  isOnline: boolean
}

export type PendingJoinRequestView = {
  id: string
  name: string
  avatar: string
  teamId: number
  requestedAt: number
}

export type RoomJoinResultView =
  | { approved: true; room: RoomStateView; sessionToken: string; memberId: string; serverUrl?: string }
  | { approved: false; message: string }

export type RoomSessionView = { room: RoomStateView; sessionToken: string; memberId: string; serverUrl?: string }

export type RoomStateView = {
  code: string
  status: 'open' | 'playing' | 'finished'
  hostId: string
  teamCount: number
  gameMode?: 'classic' | 'chaos'
  chaosIntensity?: ChaosIntensity
  hintsEnabled: boolean
  mediaSettings: {
    audioEnabled: boolean
    videoEnabled: boolean
    textChatEnabled: boolean
    mimeEnabled: boolean
  }
  members: RoomMemberView[]
}

export type RoomSettingsUpdate = Partial<RoomStateView['mediaSettings']> & {
  hintsEnabled?: boolean
}

export type MatchStateView = {
  status: 'playing' | 'finished'
  endReason: 'winner' | 'cards-exhausted' | null
  turnStatus: 'waiting' | 'active'
  currentTeamId: number
  currentTeamName: string
  starterId: string | null
  secondsLeft: number
  chaos?: { intensity: ChaosIntensity; phase: 'ready' | 'instructions' | 'memory' | 'active'; challenge: ChaosChallengeId | null; availableChallenges: ChaosChallengeId[]; memorySeconds: number; hintItemIndex: number | null; pendingWheels: Record<number, number>; pendingChallenges: Record<number, ChaosChallengeId[]>; achievements: Record<number, ChaosAchievementId[]>; completedChallenges: Record<number, ChaosChallengeId[]>; shields: Record<number, number>; duel?: { teamIds: [number, number]; scores: Record<number, number> }; lastEvent?: { id: number; teamId: number; label: string }; inventory: Record<number, ChaosPowerId[]>; activePower: ChaosPowerId | null; powerUsed: boolean; frozenSeconds: number; clockLimit: number; revealAt?: number }
  boardLength: number
  winnerTeamId: number | null
  ranking?: RankingEntry[]
  totalCorrectAnswers?: number
  turnIndex: number
  category: string
  teams: Array<{
    id: number
    name: string
    color: string
    position: number
    correctAnswers?: number
    completedCards?: number
    bonusPoints?: number
    perfectCards?: number
    powersUsed?: number
    challengesCompleted?: number
    duelsPlayed?: number
    duelsWon?: number
    shieldsUsed?: number
    members: Array<{
      id: string
      name: string
      avatar: string
    }>
  }>
}

export type PrivateTurnView = {
  teamId: number
  turnIndex?: number
  role: 'human-gives' | 'human-guesses' | 'watching'
  itemIndex: number
  results?: Array<'pending' | 'correct' | 'skipped'>
  category: string
  starterId: string | null
  canStart: boolean
  canUseLifeline?: boolean
  forbiddenWords?: string[]
  item?: { hint?: string }
  items?: Array<Pick<GameItem, 'word'>>
}

export type ChatMessageView = {
  id: string
  senderId: string
  senderName: string
  senderAvatar: string
  text: string
  sentAt: string
}

export type MediaPeerView = {
  memberId: string
  memberName: string
  memberAvatar: string
}

export type MediaSignal =
  | { type: 'description'; description: { type: 'offer' | 'answer'; sdp: string } }
  | {
    type: 'candidate'
    candidate: {
      candidate: string
      sdpMid?: string | null
      sdpMLineIndex?: number | null
      usernameFragment?: string | null
    }
  }

export type MediaIceServerView = {
  urls: string[]
  username?: string
  credential?: string
  credentialType?: 'password'
}

export type MediaJoinView = { peers: MediaPeerView[]; iceServers: MediaIceServerView[] }

export interface ClientToServerEvents {
  'room:create': (payload: {
    name: string
    avatar: string
    teamCount: number
    gameMode?: 'classic' | 'chaos'
    chaosIntensity?: ChaosIntensity
    hintsEnabled?: boolean
    mediaSettings?: RoomStateView['mediaSettings']
  }, ack: Ack<RoomSessionView>) => void
  'room:join': (payload: {
    code: string
    name: string
    avatar: string
    teamId?: number
  }, ack: Ack<RoomSessionView | { requestPending: true }>) => void
  'room:join:decide': (payload: { requestId: string; approved: boolean; teamId?: number }, ack: Ack<{ decided: true }>) => void
  'room:team': (payload: { memberId: string; teamId: number }, ack: Ack<{ room: RoomStateView }>) => void
  'room:kick': (payload: { memberId: string }, ack: Ack<{ removed: true }>) => void
  'room:leave': (ack: Ack<{ left: true }>) => void
  'match:start': (ack: Ack<{ started: true }>) => void
  'turn:start': (ack: Ack<{ started: true }>) => void
  'chaos:spin': (ack: Ack<{ selected: ChaosChallengeId }>) => void
  'chaos:test-select': (payload: { challenge: ChaosChallengeId }, ack: Ack<{ selected: ChaosChallengeId }>) => void
  'chaos:use-power': (payload: { power: ChaosPowerId }, ack: Ack<{ used: true }>) => void
  'chaos:test-award': (payload: { power: ChaosPowerId }, ack: Ack<{ awarded: true }>) => void
  'match:select-item': (payload: { itemIndex: number }, ack: Ack<{ selected: true }>) => void
  'match:resolve': (payload: { correct: boolean; itemIndex: number }, ack: Ack<{ resolved: true }>) => void
  'chat:send': (payload: { text: string }, ack: Ack<{ sent: true }>) => void
  'media:join': (ack: Ack<MediaJoinView>) => void
  'media:signal': (payload: { toMemberId: string; signal: MediaSignal }, ack: Ack<{ sent: true }>) => void
  'media:leave': (ack: Ack<{ left: true }>) => void
  'room:settings': (payload: RoomSettingsUpdate, ack: Ack<{ room: RoomStateView }>) => void
}

export interface ServerToClientEvents {
  'turn:time-expired': () => void
  'match:preparing': (payload: { active: boolean }) => void
  'room:state': (room: RoomStateView) => void
  'room:join-request': (request: PendingJoinRequestView) => void
  'room:join-requests': (requests: PendingJoinRequestView[]) => void
  'room:join-result': (result: RoomJoinResultView) => void
  'room:removed': (payload: { message: string }) => void
  'match:state': (match: MatchStateView) => void
  'turn:private': (turn: PrivateTurnView) => void
  'chat:message': (message: ChatMessageView) => void
  'room:closed': (payload: { message: string }) => void
  'server:error': (message: string) => void
  'media:peer-joined': (peer: MediaPeerView) => void
  'media:peer-left': (payload: { memberId: string }) => void
  'media:signal': (payload: { from: MediaPeerView; signal: MediaSignal }) => void
  'media:closed': () => void
}
