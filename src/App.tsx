import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent, type FormEvent } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Ban,
  Check,
  CircleHelp,
  Copy,
  Flag,
  Globe,
  Heart,
  KeyRound,
  Lightbulb,
  Layers,
  LoaderCircle,
  LogOut,
  Sparkles,
  Smartphone,
  Trophy,
  UserPlus,
  Users,
  Zap,
  X,
} from 'lucide-react'
import { io, type Socket } from 'socket.io-client'
import './App.css'
import BoardTrack from './components/BoardTrack.tsx'
import RoundClock from './components/RoundClock.tsx'
import VictoryCelebration from './components/VictoryCelebration.tsx'
import SocialLinks from './components/SocialLinks.tsx'
import ChaosPowers from './components/ChaosPowers.tsx'
import ChaosWheel from './components/ChaosWheel.tsx'
import ChaosEventNotice from './components/ChaosEventNotice.tsx'
import ChaosAchievements from './components/ChaosAchievements.tsx'
import { CHAOS_SPIN_MS, chaosChallenges, type ChaosAchievementId, type ChaosChallengeId, type ChaosIntensity, type ChaosPowerId } from './game/chaos.ts'
import { chaosHintForCardItem, forbiddenWordsForCardItem, isChaosCardApproved } from './game/chaos-enrichment.ts'
import { rankTeams } from './game/ranking.ts'
import PlayerAvatar from './components/PlayerAvatar.tsx'
import { avatarCategories, avatarOptions, defaultAvatar, getLegacyAvatar, isAvatar } from './game/avatars.ts'
import { readLocalUsedContentIds, recordLocalCardUsage } from './game/cardHistory.ts'
import { LOCAL_CHAOS_ACHIEVEMENT_KEY, readLocalChaosAchievements, recordLocalChaosAchievements } from './game/chaosAchievementHistory.ts'
import type { GameCard } from './game/catalog.ts'
import {
  currentTeam,
  awardChaosPower,
  beginChaosChallenge,
  prepareChaosChallenge,
  resolveChaosDuelItem,
  resolveCurrentItem,
  selectChaosDuelItem,
  selectCurrentItem,
  startCurrentTurn,
  startMatch,
  tickMatch,
  activateChaosPower,
  type MatchState,
} from './game/engine.ts'
import type {
  ClientToServerEvents,
  AckResult,
  ChatMessageView,
  MatchStateView,
  PendingJoinRequestView,
  PrivateTurnView,
  RoomStateView,
  ServerToClientEvents,
} from './realtime/protocol.ts'

type Screen = 'home' | 'game-mode' | 'profile' | 'mode' | 'setup' | 'match' | 'online-room' | 'online-match' | 'help' | 'credits' | 'support' | 'helpdesk'
type OnlineAction = 'create' | 'join' | null
type RealtimeSocket = Socket<ServerToClientEvents, ClientToServerEvents>
const configuredRealtimeServer = import.meta.env.VITE_SERVER_URL?.trim()
  || (import.meta.env.PROD ? 'https://api.maxaka.com' : undefined)
const RoomMedia = lazy(() => import('./components/RoomMedia.tsx'))
const chaosDevEnabled = import.meta.env.DEV && import.meta.env.VITE_ENABLE_CHAOS === 'true'
const localChaosAchievementEvent = 'maxaka:chaos-achievements-changed'
const emptyChaosAchievementHistory: readonly ChaosAchievementId[] = []
let cachedChaosAchievementStorage: string | null | undefined
let cachedChaosAchievementHistory: readonly ChaosAchievementId[] = emptyChaosAchievementHistory

function subscribeChaosAchievementHistory(listener: () => void): () => void {
  window.addEventListener('storage', listener)
  window.addEventListener(localChaosAchievementEvent, listener)
  return () => {
    window.removeEventListener('storage', listener)
    window.removeEventListener(localChaosAchievementEvent, listener)
  }
}

function getChaosAchievementHistory(): readonly ChaosAchievementId[] {
  let serialized: string | null
  try {
    serialized = window.localStorage.getItem(LOCAL_CHAOS_ACHIEVEMENT_KEY)
  } catch (error) {
    console.error('Falha ao ler o histórico local de conquistas:', error)
    return emptyChaosAchievementHistory
  }
  if (serialized === cachedChaosAchievementStorage) return cachedChaosAchievementHistory
  cachedChaosAchievementStorage = serialized
  try {
    cachedChaosAchievementHistory = readLocalChaosAchievements(window.localStorage)
  } catch (error) {
    console.error('Falha ao ler o histórico local de conquistas:', error)
    cachedChaosAchievementHistory = emptyChaosAchievementHistory
  }
  return cachedChaosAchievementHistory
}

function getServerChaosAchievementHistory(): readonly ChaosAchievementId[] {
  return emptyChaosAchievementHistory
}

function saveChaosAchievementHistory(achievements: readonly ChaosAchievementId[]): void {
  const saved = recordLocalChaosAchievements(window.localStorage, achievements)
  cachedChaosAchievementStorage = JSON.stringify(saved)
  cachedChaosAchievementHistory = saved
  window.dispatchEvent(new Event(localChaosAchievementEvent))
}
const supportCategories = [
  'Conta e autenticação',
  'Salas e convites',
  'Problemas durante as partidas',
  'Chat e áudio',
  'Perguntas e respostas',
  'Pagamentos e apoio financeiro',
  'Erros técnicos',
  'Sugestões de melhoria',
  'Outros',
] as const
const supportWhatsAppUrl = 'https://wa.me/258845309072?text=Ol%C3%A1!%20Preciso%20de%20ajuda%20com%20o%20jogo%20MAXAKA.'
const supportPhoneNumber = '+258 845 309 072'
const supportFAQs = [
  { question: 'Preciso de criar uma conta?', answer: 'Não. Podes jogar partidas locais sem conta. Nas salas online, o teu nome e perfil são temporários e associados à sala.' },
  { question: 'Como jogar uma partida?', answer: 'Uma pessoa dá pistas para a equipa adivinhar os cinco itens da carta em 30 segundos. Quem vê a carta pode escolher qualquer item; cada acerto avança uma casa e passar não avança.' },
  { question: 'Como crio uma sala e convido amigos?', answer: 'Escolhe “Jogar online” e cria uma sala. Partilha o código de seis caracteres com os teus amigos para entrarem.' },
  { question: 'Como entro numa sala?', answer: 'Escolhe “Jogar online”, indica o código recebido e o teu nome para entrar na sala.' },
  { question: 'O que faço se o chat não funcionar?', answer: 'Confirma que o anfitrião não desativou o chat nas permissões da sala e que a ligação à Internet está ativa.' },
  { question: 'Como ativo o áudio?', answer: 'Entra na chamada da sala e ativa o microfone. O navegador pedirá autorização; permite o acesso apenas se quiseres. O áudio é ponto a ponto e algumas redes precisam de TURN.' },
  { question: 'O jogo está lento ou não consigo entrar. O que faço?', answer: 'Atualiza a página, verifica a ligação e confirma o código da sala. Se o problema continuar, contacta o suporte e descreve o que aconteceu.' },
  { question: 'Como envio uma captura de ecrã ao suporte?', answer: 'Prepara a mensagem no formulário e, depois de abrir o WhatsApp, anexa a imagem diretamente na conversa.' },
  { question: 'Como faço um apoio financeiro?', answer: 'Consulta a secção “Apoiar o MAXAKA” para veres os métodos disponíveis. Se tiveres dúvidas, podes contactar o suporte pelo WhatsApp.' },
] as const

const supportMethods = [
  { id: 'mpesa-sonia', name: 'M-Pesa', logo: '/payment-methods/mpesa.png', number: '845309072', holder: 'Sonia M--', detail: 'Número M-Pesa' },
  { id: 'emola-ambrosio', name: 'eMola', logo: '/payment-methods/emola.png', number: '864001519', holder: 'Ambrósio Rafael', detail: 'Número eMola' },
  { id: 'bim-ambrosio', name: 'Millennium BIM', logo: '/payment-methods/millennium-bim.png', number: '118769129', holder: 'Ambrósio Rafael', detail: 'Número de conta' },
] as const

type Player = {
  id: string
  name: string
  avatar: string
}

type Team = {
  id: number
  name: string
  color: string
  members: Player[]
}

const avatars = avatarOptions.map(({ id }) => id)
const teamColors = ['orange', 'blue', 'green', 'purple', 'pink']

function HintSetting({
  enabled,
  onChange,
  disabled = false,
  description,
}: {
  enabled: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  description?: string
}) {
  return (
    <div className="hint-setting">
      <div className="hint-setting-copy">
        <strong>Pistas</strong>
        <span>{description ?? (enabled ? 'Os jogadores podem ver pistas durante a partida.' : 'Não será apresentada nenhuma pista durante a partida.')}</span>
      </div>
      <div className="hint-setting-options" role="group" aria-label="Configuração de pistas">
        <button
          className={`hint-setting-option ${enabled ? 'hint-setting-option-active' : ''}`}
          type="button"
          aria-pressed={enabled}
          disabled={disabled}
          onClick={() => onChange(true)}
        >
          <Lightbulb size={15} aria-hidden="true" /> Activadas
        </button>
        <button
          className={`hint-setting-option ${!enabled ? 'hint-setting-option-active' : ''}`}
          type="button"
          aria-pressed={!enabled}
          disabled={disabled}
          onClick={() => onChange(false)}
        >
          <Ban size={15} aria-hidden="true" /> Desactivadas
        </button>
      </div>
    </div>
  )
}

function JoinRequests({
  requests,
  teamCount,
  onTeamChange,
  onDecision,
}: {
  requests: PendingJoinRequestView[]
  teamCount: number
  onTeamChange: (requestId: string, teamId: number) => void
  onDecision: (request: PendingJoinRequestView, approved: boolean) => void
}) {
  if (requests.length === 0) return null

  return (
    <section className="join-requests" aria-labelledby="join-requests-title">
      <div className="join-requests-heading">
        <div><span className="eyebrow">PEDIDOS DE ENTRADA</span><h2 id="join-requests-title">Novos jogadores</h2></div>
        <span className="join-request-count">{requests.length}</span>
      </div>
      <ul className="join-request-list">
        {requests.map((request) => (
          <li className="join-request" key={request.id}>
            <PlayerAvatar avatar={request.avatar} name={request.name} className="join-request-avatar" />
            <strong>{request.name}</strong>
            <label className="visually-hidden" htmlFor={`join-team-${request.id}`}>Equipa de {request.name}</label>
            <select id={`join-team-${request.id}`} value={request.teamId} onChange={(event) => onTeamChange(request.id, Number(event.target.value))}>
              {Array.from({ length: teamCount }, (_, index) => <option key={index + 1} value={index + 1}>Equipa {index + 1}</option>)}
            </select>
            <button className="join-request-approve" type="button" onClick={() => onDecision(request, true)} aria-label={`Aceitar ${request.name}`}><Check size={17} aria-hidden="true" /></button>
            <button className="join-request-deny" type="button" onClick={() => onDecision(request, false)} aria-label={`Recusar ${request.name}`}><X size={17} aria-hidden="true" /></button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function loadSavedAvatar(): string {
  try {
    const saved = window.localStorage.getItem('maxaka.avatar')
    return saved && isAvatar(saved) ? saved : defaultAvatar
  } catch {
    return defaultAvatar
  }
}

function createTeams(count: number, player: Player): Team[] {
  return Array.from({ length: count }, (_, index) => {
    const team: Team = {
      id: index + 1,
      name: `Equipa ${index + 1}`,
      color: teamColors[index % teamColors.length],
      members: [],
    }

    if (index === 0) team.members.push(player)

    return team
  })
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.append(field)
  let copied = false
  try {
    field.select()
    copied = document.execCommand('copy')
  } finally {
    field.remove()
  }
  if (!copied) throw new Error('O navegador não permitiu copiar o texto.')
}

function updateHeroArtPointer(art: HTMLDivElement, clientX: number, clientY: number) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    resetHeroArtPointer(art)
    return
  }
  const bounds = art.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return

  const x = Math.max(-1, Math.min(1, ((clientX - bounds.left) / bounds.width - 0.5) * 2))
  const y = Math.max(-1, Math.min(1, ((clientY - bounds.top) / bounds.height - 0.5) * 2))

  art.querySelectorAll<HTMLElement>('[data-pointer-depth]').forEach((layer) => {
    const depth = Number(layer.dataset.pointerDepth)
    if (!Number.isFinite(depth)) return
    layer.style.setProperty('--pointer-x', `${x * depth * 7}px`)
    layer.style.setProperty('--pointer-y', `${y * depth * 6}px`)
  })
}

function resetHeroArtPointer(art: HTMLDivElement) {
  art.querySelectorAll<HTMLElement>('[data-pointer-depth]').forEach((layer) => {
    layer.style.removeProperty('--pointer-x')
    layer.style.removeProperty('--pointer-y')
  })
}

function App() {
  const [screen, setScreen] = useState<Screen>('home')
  const [gameModeIntent, setGameModeIntent] = useState<'menu' | 'local' | 'create'>('menu')
  const [gameMode, setGameMode] = useState<'classic' | 'chaos'>('classic')
  const [chaosIntensity, setChaosIntensity] = useState<ChaosIntensity>('normal')
  const [spinningChaos, setSpinningChaos] = useState(false)
  const [activeHomeSection, setActiveHomeSection] = useState<'home' | 'home-how-to-play' | 'home-modes'>('home')
  const [supportSubject, setSupportSubject] = useState('')
  const [supportCategory, setSupportCategory] = useState<(typeof supportCategories)[number]>(supportCategories[0])
  const [supportDescription, setSupportDescription] = useState('')
  const [supportScreenshotName, setSupportScreenshotName] = useState('')
  const [preparedSupportUrl, setPreparedSupportUrl] = useState('')
  const [supportCenterNotice, setSupportCenterNotice] = useState('')
  const [supportPhoneNotice, setSupportPhoneNotice] = useState('')
  const [onlineAction, setOnlineAction] = useState<OnlineAction>(null)
  const [playerName, setPlayerName] = useState('')
  const [avatar, setAvatar] = useState(loadSavedAvatar)
  const [avatarCategoryId, setAvatarCategoryId] = useState(avatarCategories[0].id)
  const [avatarNotice, setAvatarNotice] = useState('')
  const [supportNotice, setSupportNotice] = useState('')
  const [copiedSupportMethod, setCopiedSupportMethod] = useState<string | null>(null)
  const [teamCount, setTeamCount] = useState(2)
  const [createHintsEnabled, setCreateHintsEnabled] = useState(false)
  const [shownHintKey, setShownHintKey] = useState('')
  const [createRoomSettings, setCreateRoomSettings] = useState<RoomStateView['mediaSettings']>({
    audioEnabled: true,
    videoEnabled: false,
    textChatEnabled: true,
    mimeEnabled: true,
  })
  const [teams, setTeams] = useState<Team[]>([])
  const [localPlayerDrafts, setLocalPlayerDrafts] = useState<Record<number, string>>({})
  const [loadedLocalCards, setLoadedLocalCards] = useState<GameCard[] | null>(null)
  const [loadingLocalGame, setLoadingLocalGame] = useState(false)
  const [localExpiredAt, setLocalExpiredAt] = useState(0)
  const [onlineExpiredAt, setOnlineExpiredAt] = useState(0)
  const [match, setMatch] = useState<MatchState | null>(null)
  const [selectedTeam, setSelectedTeam] = useState(1)
  const [notice, setNotice] = useState('')
  const [roomCode, setRoomCode] = useState('')
  const [joinTeamId, setJoinTeamId] = useState<number | undefined>(undefined)
  const [realtime, setRealtime] = useState<RealtimeSocket | null>(null)
  const [myOnlineMemberId, setMyOnlineMemberId] = useState('')
  const [onlineRoom, setOnlineRoom] = useState<RoomStateView | null>(null)
  const [pendingJoinRequests, setPendingJoinRequests] = useState<PendingJoinRequestView[]>([])
  const [onlineMatch, setOnlineMatch] = useState<MatchStateView | null>(null)
  const [preparingOnlineGame, setPreparingOnlineGame] = useState(false)
  const [matchLoadTimedOut, setMatchLoadTimedOut] = useState(false)
  const [privateTurn, setPrivateTurn] = useState<PrivateTurnView | null>(null)
  const [onlineSelectedItemIndex, setOnlineSelectedItemIndex] = useState(0)
  const [selectingOnlineItem, setSelectingOnlineItem] = useState(false)
  const [turnStarting, setTurnStarting] = useState(false)
  const [chatMessages, setChatMessages] = useState<ChatMessageView[]>([])
  const [chatDraft, setChatDraft] = useState('')
  const localChaosAchievementHistory = useSyncExternalStore(subscribeChaosAchievementHistory, getChaosAchievementHistory, getServerChaosAchievementHistory)
  const matchRef = useRef(match)
  const realtimeRef = useRef<RealtimeSocket | null>(null)
  const leavingDestinationRef = useRef<'mode' | 'home' | null>(null)

  const currentPlayer: Player = {
    id: 'local-player',
    name: playerName.trim() || 'Jogador',
    avatar,
  }
  const activeTeam = match ? currentTeam(match) : undefined
  const activeTurn = match?.turn
  const localChaosChoices = match?.chaos?.availableChallenges.filter((challenge) => challenge !== 'forbidden' || Boolean(activeTurn && isChaosCardApproved(activeTurn.card))) ?? []
  const activeLocalPlayer = match && activeTeam && activeTeam.members.length > 0
    ? activeTeam.members[((match.teamTurnsPlayed[activeTeam.id] ?? 0) + (match.chaos?.challenge === 'switch' ? 1 : 0)) % activeTeam.members.length]
    : undefined
  const onlinePrivateTurn = onlineMatch && privateTurn
    && (privateTurn.turnIndex === undefined || privateTurn.turnIndex === onlineMatch.turnIndex)
    ? privateTurn
    : null
  const onlineDuelParticipant = Boolean(onlineMatch?.chaos?.duel?.teamIds.includes(onlinePrivateTurn?.teamId ?? -1))
  const onlineHintKey = onlineMatch && onlinePrivateTurn
    ? `online:${onlineMatch.turnIndex}:${onlinePrivateTurn.teamId}:${onlinePrivateTurn.itemIndex}`
    : ''
  const onlineTeamCounts = onlineRoom
    ? Array.from({ length: onlineRoom.teamCount }, (_, index) => onlineRoom.members.filter((member) => member.teamId === index + 1).length)
    : []
  const canStartOnline = onlineTeamCounts.length > 1 && onlineTeamCounts.every((count) => count >= 2 && count <= 6)
  const onlineWinner = onlineMatch?.teams.find((team) => team.id === onlineMatch.winnerTeamId)
  const onlineStarterName = onlineRoom?.members.find((member) => member.id === onlineMatch?.starterId)?.name
  const localDuel = match?.chaos?.duel
  const localDuelOpponent = match?.teams.find((team) => team.id === localDuel?.teamIds[1])
  const localWinner = match?.winnerTeamId !== null ? match?.teams.find((team) => team.id === match.winnerTeamId) : null
  const onlineWinnerInProgress = onlineMatch?.winnerTeamId !== null && onlineMatch?.teams.some((team) => team.position < onlineMatch.boardLength)
  const localWinnerInProgress = match?.winnerTeamId !== null && match?.teams.some((team) => team.position < match.boardLength)
  const selectedAvatarCategory = avatarCategories.find((category) => category.id === avatarCategoryId) ?? avatarCategories[0]
  const localPlayerCount = teams.reduce((count, team) => count + team.members.length, 0)
  const suggestedLocalPlayerCount = teamCount * 2

  useEffect(() => {
    const current = matchRef.current
    if (!current || current.status !== 'playing' || (current.turnStatus !== 'active' && current.chaos?.phase !== 'memory')) return
    const timer = window.setInterval(() => {
      const currentMatch = matchRef.current
      if (currentMatch) {
        const next = tickMatch(currentMatch)
        if (next !== currentMatch && currentMatch.turnStatus === 'active' && currentMatch.secondsLeft <= 1) setLocalExpiredAt(Date.now())
        setLocalMatch(next)
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [match?.status, match?.turnStatus, match?.turn?.role, match?.chaos?.phase])

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [screen])

  useEffect(() => {
    const earned = [
      ...Object.values(match?.chaos?.achievements ?? {}).flat(),
      ...Object.values(onlineMatch?.chaos?.achievements ?? {}).flat(),
    ]
    if (!earned.length) return
    try {
      saveChaosAchievementHistory(earned)
    } catch (error) {
      console.error('Falha ao guardar o histórico local de conquistas:', error)
    }
  }, [match?.chaos?.achievements, onlineMatch?.chaos?.achievements])

  useEffect(() => {
    if (!match || match.status !== 'finished') return
    try {
      window.localStorage.setItem('maxaka:last-result:v1', JSON.stringify({
        winnerTeamId: match.winnerTeamId,
        endReason: match.endReason,
        ranking: rankTeams(match.teams, match.winnerTeamId),
        totalCorrectAnswers: match.teams.reduce((sum, team) => sum + team.correctAnswers, 0),
        finishedAt: new Date().toISOString(),
      }))
    } catch (error) {
      console.error('Não foi possível guardar o resultado local:', error)
    }
  }, [match])

  useEffect(() => {
    if (screen !== 'online-match' || onlineMatch) return
    const timer = window.setTimeout(() => setMatchLoadTimedOut(true), 15000)
    return () => window.clearTimeout(timer)
  }, [screen, onlineMatch])

  useEffect(() => {
    if (screen !== 'home' || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const homeScreen = document.querySelector<HTMLElement>('.home-screen')
    if (!homeScreen) return

    const revealTargets = homeScreen.querySelectorAll<HTMLElement>('[data-reveal]')
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return
        entry.target.classList.add('is-visible')
        observer.unobserve(entry.target)
      })
    }, { threshold: 0, rootMargin: '0px 0px 48px 0px' })

    revealTargets.forEach((target) => observer.observe(target))
    homeScreen.classList.add('home-reveal-ready')

    return () => {
      observer.disconnect()
      homeScreen.classList.remove('home-reveal-ready')
    }
  }, [screen])

  useEffect(() => {
    if (screen !== 'home' || !('IntersectionObserver' in window)) return

    const homeScreen = document.querySelector<HTMLElement>('.home-screen')
    const sections = [
      { id: 'home' as const, element: homeScreen?.querySelector<HTMLElement>('.home-hero') },
      { id: 'home-how-to-play' as const, element: homeScreen?.querySelector<HTMLElement>('#home-how-to-play') },
      { id: 'home-modes' as const, element: homeScreen?.querySelector<HTMLElement>('#home-modes') },
    ].filter((section): section is { id: 'home' | 'home-how-to-play' | 'home-modes'; element: HTMLElement } => Boolean(section.element))

    if (!sections.length) return

    let activeObserver: IntersectionObserver | null = null
    const observeActiveSection = () => {
      activeObserver?.disconnect()
      const bandHeight = Math.min(window.innerHeight, Math.max(48, Math.round(window.innerHeight * 0.14)))
      const inset = Math.round((window.innerHeight - bandHeight) / 2)

      activeObserver = new IntersectionObserver((entries) => {
        const intersectingSections = entries.filter((entry) => entry.isIntersecting)
        if (!intersectingSections.length) return

        const currentSection = intersectingSections.reduce((closest, entry) =>
          entry.intersectionRect.height > closest.intersectionRect.height ? entry : closest,
        )
        const activeSection = sections.find((section) => section.element === currentSection.target)
        if (activeSection) setActiveHomeSection(activeSection.id)
      }, { rootMargin: `-${inset}px 0px -${inset}px 0px`, threshold: 0 })

      sections.forEach(({ element }) => activeObserver?.observe(element))
    }

    observeActiveSection()
    window.addEventListener('resize', observeActiveSection, { passive: true })

    return () => {
      window.removeEventListener('resize', observeActiveSection)
      activeObserver?.disconnect()
    }
  }, [screen])

  function beginProfile() {
    setOnlineAction(null)
    setScreen('profile')
  }

  function openGameModes(intent: 'menu' | 'local' | 'create' = 'menu') {
    setGameModeIntent(intent)
    setScreen('game-mode')
  }

  function chooseGameMode(mode: 'classic' | 'chaos') {
    setGameMode(mode)
    if (gameModeIntent === 'local') beginProfile()
    else if (gameModeIntent === 'create') beginOnline('create')
    else setScreen('mode')
  }

  function beginOnline(action: Exclude<OnlineAction, null>) {
    setOnlineAction(action)
    if (action === 'join') setJoinTeamId(undefined)
    setNotice('')
    setScreen('profile')
  }

  function goHome() {
    setScreen('home')
    setActiveHomeSection('home')
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  function scrollToHomeSection(id: string) {
    const target = document.getElementById(id)
    if (!target) return

    const headerHeight = document.querySelector<HTMLElement>('.topbar-home')?.getBoundingClientRect().height ?? 0
    const availableHeight = Math.max(0, window.innerHeight - headerHeight)
    const targetTop = target.getBoundingClientRect().top + window.scrollY
    const scrollTop = target.offsetHeight <= availableHeight
      ? targetTop + target.offsetHeight / 2 - headerHeight - availableHeight / 2
      : targetTop - headerHeight - 16

    window.scrollTo({
      top: Math.max(0, scrollTop),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }

  function connectRealtime(): RealtimeSocket {
    const existingClient = realtimeRef.current
    if (existingClient?.connected) return existingClient
    existingClient?.disconnect()
    realtimeRef.current = null
    setRealtime(null)

    const token = sessionStorage.getItem('maxaka.session')
    const serverUrl = import.meta.env.DEV
      ? (chaosDevEnabled ? undefined : configuredRealtimeServer)
      : sessionStorage.getItem('maxaka.server') || configuredRealtimeServer
    const client = io(serverUrl, {
      auth: token ? { sessionToken: token } : {},
      reconnection: true,
      reconnectionDelay: 800,
    })
    client.on('connect', () => {
      setNotice('')
      setRealtime(client)
      setMyOnlineMemberId(sessionStorage.getItem('maxaka.member') ?? '')
    })
    client.on('room:state', (room) => {
      setOnlineRoom(room)
      setScreen((current) => room.status === 'open' && current === 'online-match' ? current : room.status === 'open' ? 'online-room' : 'online-match')
    })
    client.on('match:preparing', ({ active }) => {
      setPreparingOnlineGame(active)
      if (active) {
        setMatchLoadTimedOut(false)
      }
    })
    client.on('room:join-requests', setPendingJoinRequests)
    client.on('room:join-request', (request) => {
      setPendingJoinRequests((current) => current.some((entry) => entry.id === request.id)
        ? current
        : [...current, request])
    })
    client.on('room:join-result', (result) => {
      if (!result.approved) {
        setNotice(result.message)
        return
      }
      sessionStorage.setItem('maxaka.session', result.sessionToken)
      sessionStorage.setItem('maxaka.member', result.memberId)
      if (result.serverUrl) sessionStorage.setItem('maxaka.server', result.serverUrl)
      else sessionStorage.removeItem('maxaka.server')
      setMyOnlineMemberId(result.memberId)
      client.auth = { sessionToken: result.sessionToken }
      setOnlineRoom(result.room)
      setScreen('online-match')
      setNotice('')
    })
    client.on('room:removed', ({ message }) => {
      setPreparingOnlineGame(false)
      sessionStorage.removeItem('maxaka.session')
      sessionStorage.removeItem('maxaka.member')
      sessionStorage.removeItem('maxaka.server')
      setOnlineRoom(null)
      setOnlineMatch(null)
      setPrivateTurn(null)
      setPendingJoinRequests([])
      setMyOnlineMemberId('')
      setChatMessages([])
      setScreen('mode')
      setNotice(message)
      realtimeRef.current = null
      setRealtime(null)
      client.disconnect()
    })
    client.on('match:state', (matchState) => {
      setPreparingOnlineGame(false)
      setMatchLoadTimedOut(false)
      setOnlineMatch(matchState)
      setPrivateTurn((current) => current && (
        current.turnIndex === undefined
          ? current.teamId === matchState.currentTeamId
          : current.turnIndex === matchState.turnIndex
      ) ? current : null)
      if (matchState.status === 'playing' || matchState.status === 'finished') setScreen('online-match')
    })
    client.on('turn:private', (turn) => {
      setPrivateTurn(turn)
      setOnlineSelectedItemIndex(turn.itemIndex)
    })
    client.on('turn:time-expired', () => setOnlineExpiredAt(Date.now()))
    client.on('chat:message', (message) => setChatMessages((current) => [...current, message].slice(-50)))
    client.on('room:closed', ({ message }) => {
      setPreparingOnlineGame(false)
      const destination = leavingDestinationRef.current ?? 'mode'
      leavingDestinationRef.current = null
      sessionStorage.removeItem('maxaka.session')
      sessionStorage.removeItem('maxaka.member')
      sessionStorage.removeItem('maxaka.server')
      setOnlineRoom(null)
      setOnlineMatch(null)
      setPrivateTurn(null)
      setPendingJoinRequests([])
      setMyOnlineMemberId('')
      setChatMessages([])
      setScreen(destination)
      setNotice(message)
      realtimeRef.current = null
      setRealtime(null)
      client.disconnect()
    })
    client.on('server:error', setNotice)
    client.on('connect_error', (error) => {
      console.error('Falha ao ligar à sala online:', error)
      setNotice('Não foi possível ligar à sala. Tenta novamente.')
    })
    client.on('disconnect', (reason) => {
      setPreparingOnlineGame(false)
      if (reason !== 'io client disconnect') setNotice('Ligação perdida. A tentar voltar à sala…')
    })
    realtimeRef.current = client
    return client
  }

  useEffect(() => {
    if (sessionStorage.getItem('maxaka.session')) connectRealtime()
  }, [])

  function saveAvatarPreference(): void {
    try {
      window.localStorage.setItem('maxaka.avatar', avatar)
      setAvatarNotice('')
    } catch {
      setAvatarNotice('Não foi possível guardar o avatar neste dispositivo. A escolha continua ativa nesta sessão.')
    }
  }

  function continueFromProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (playerName.trim().length < 2) {
      setNotice('Escolhe um nome com pelo menos 2 caracteres.')
      return
    }

    saveAvatarPreference()
    setNotice('')
    if (onlineAction) {
      const client = connectRealtime()
      const displayName = playerName.trim()
      const legacyAvatar = getLegacyAvatar(avatar)
      if (onlineAction === 'create') {
        const createOnServer = (sentAvatar: string): void => {
          client.timeout(5000).emit(
            'room:create',
            {
              name: displayName,
              avatar: sentAvatar,
              teamCount,
              ...(gameMode === 'chaos' ? { gameMode, chaosIntensity } : {}),
              hintsEnabled: createHintsEnabled,
              mediaSettings: createRoomSettings,
            },
            (error, result) => {
              if (error || !result) {
                setNotice('Não foi possível criar a sala. Verifica a ligação e tenta novamente.')
              } else if (result.ok) {
                if (gameMode === 'chaos' && result.data.room.gameMode !== 'chaos') {
                  client.emit('room:leave', () => {})
                  setNotice('Este servidor não suporta o modo Caos. Atualiza a aplicação ou tenta novamente mais tarde.')
                  return
                }
                sessionStorage.setItem('maxaka.session', result.data.sessionToken)
                sessionStorage.setItem('maxaka.member', result.data.memberId)
                if (result.data.serverUrl) sessionStorage.setItem('maxaka.server', result.data.serverUrl)
                else sessionStorage.removeItem('maxaka.server')
                setMyOnlineMemberId(result.data.memberId)
                client.auth = { sessionToken: result.data.sessionToken }
                setOnlineRoom(result.data.room)
                setChatMessages([])
                setScreen('online-room')
              } else if (result.error === 'Escolhe um avatar disponível.' && sentAvatar === avatar && legacyAvatar) {
                createOnServer(legacyAvatar)
              } else {
                setNotice(result.error)
              }
            },
          )
        }
        createOnServer(avatar)
      } else {
        const joinPayload = {
          code: roomCode.trim().toUpperCase(),
          name: displayName,
          avatar,
          teamId: joinTeamId,
        }
        const joinOnServer = (activeClient: RealtimeSocket, redirects = 0, sentAvatar = avatar): void => {
          activeClient.timeout(5000).emit('room:join', { ...joinPayload, avatar: sentAvatar }, (error, result) => {
            if (!error && result && !result.ok && result.redirectTo && redirects < 2) {
              sessionStorage.setItem('maxaka.server', result.redirectTo)
              if (realtimeRef.current === activeClient) {
                realtimeRef.current = null
                setRealtime(null)
              }
              activeClient.disconnect()
              const ownerClient = connectRealtime()
              const retryJoin = () => joinOnServer(ownerClient, redirects + 1, sentAvatar)
              if (ownerClient.connected) retryJoin()
              else ownerClient.once('connect', retryJoin)
              setNotice('A ligar-te ao servidor da sala…')
            } else if (!error && result && !result.ok && result.error === 'Escolhe um avatar disponível.' && sentAvatar === avatar && legacyAvatar) {
              joinOnServer(activeClient, redirects, legacyAvatar)
            } else if (error || !result) {
              setNotice('Não foi possível entrar na sala. Verifica o código e tenta novamente.')
            } else if (result.ok) {
              if ('requestPending' in result.data) {
                setNotice('Pedido enviado. Aguarda a decisão do anfitrião; esta página pode ficar aberta.')
              } else {
                sessionStorage.setItem('maxaka.session', result.data.sessionToken)
                sessionStorage.setItem('maxaka.member', result.data.memberId)
                if (result.data.serverUrl) sessionStorage.setItem('maxaka.server', result.data.serverUrl)
                else sessionStorage.removeItem('maxaka.server')
                setMyOnlineMemberId(result.data.memberId)
                activeClient.auth = { sessionToken: result.data.sessionToken }
                setOnlineRoom(result.data.room)
                setPendingJoinRequests([])
                setChatMessages([])
                setScreen(result.data.room.status === 'playing' ? 'online-match' : 'online-room')
              }
            } else {
              setNotice(result.error)
            }
          })
        }
        joinOnServer(client)
      }
      return
    }
    const initialTeams = createTeams(teamCount, currentPlayer)
    setTeams(initialTeams)
    setLocalPlayerDrafts({})
    setScreen('setup')
  }

  function changeTeamCount(value: number) {
    setTeamCount(value)
    setTeams(createTeams(value, currentPlayer))
    setLocalPlayerDrafts({})
    setSelectedTeam(1)
  }

  function addLocalPlayer(teamId: number): void {
    const name = (localPlayerDrafts[teamId] ?? '').trim()
    const team = teams.find((entry) => entry.id === teamId)
    if (!team || team.members.length >= 6) return
    if (name.length < 2) {
      setNotice('Escolhe um nome com pelo menos 2 caracteres.')
      return
    }

    const participant: Player = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      avatar: avatars[teams.reduce((total, entry) => total + entry.members.length, 0) % avatars.length] ?? defaultAvatar,
    }
    setTeams((currentTeams) => currentTeams.map((entry) =>
      entry.id === teamId ? { ...entry, members: [...entry.members, participant] } : entry,
    ))
    setLocalPlayerDrafts((current) => ({ ...current, [teamId]: '' }))
    setNotice('')
  }

  function removeLocalPlayer(playerId: string): void {
    if (playerId === currentPlayer.id) return
    setTeams((currentTeams) => currentTeams.map((team) => ({
      ...team,
      members: team.members.filter((member) => member.id !== playerId),
    })))
  }

  function movePlayer(playerId: string, destinationId: number) {
    setTeams((currentTeams) => {
      const sourceTeam = currentTeams.find((team) => team.members.some((member) => member.id === playerId))
      const destination = currentTeams.find((team) => team.id === destinationId)
      if (!sourceTeam || !destination || sourceTeam.id === destinationId || destination.members.length >= 6) return currentTeams

      const movingPlayer = sourceTeam.members.find((member) => member.id === playerId)
      if (!movingPlayer || sourceTeam.members.length <= 2) return currentTeams

      return currentTeams.map((team) => {
        if (team.id === sourceTeam.id) return { ...team, members: team.members.filter((member) => member.id !== playerId) }
        if (team.id === destinationId) return { ...team, members: [...team.members, movingPlayer] }
        return team
      })
    })
  }

  const canStartDemo = teams.length >= 2 && teams.every((team) => team.members.length >= 2 && team.members.length <= 6)

  function setLocalMatch(nextMatch: MatchState | null, cards = loadedLocalCards): boolean {
    const previousCardId = matchRef.current?.turn?.card.id
    const nextCard = nextMatch?.turn?.card
    if (nextCard && nextCard.id !== previousCardId && cards) {
      try {
        recordLocalCardUsage(window.localStorage, nextCard, cards)
      } catch (error) {
        console.error('Falha ao guardar o histórico local de conteúdos:', error)
        setNotice('Não foi possível guardar o histórico das cartas neste navegador.')
        return false
      }
    }
    matchRef.current = nextMatch
    setMatch(nextMatch)
    return true
  }

  async function startDemo() {
    if (!canStartDemo) {
      setNotice('Cada equipa precisa de ter entre 2 e 6 jogadores.')
      return
    }
    setLoadingLocalGame(true)
    try {
      const { localCards: cards } = await import('./game/catalog.ts')
      setLoadedLocalCards(cards)
      const usedContentIds = readLocalUsedContentIds(window.localStorage, cards)
      setNotice('')
      setShownHintKey('')
      try {
        if (!setLocalMatch(startMatch(teams, cards, { usedContentIds, ...(gameMode === 'chaos' ? { chaos: { intensity: chaosIntensity } } : {}) }), cards)) return
      } catch (error) {
        if (error instanceof Error && error.message.includes('conteúdos inéditos')) {
          setNotice('Todos os conteúdos deste navegador já foram usados. Nenhuma palavra será repetida; adiciona conteúdos novos para iniciar outra partida.')
          return
        }
        throw error
      }
      setScreen('match')
    } catch (error) {
      console.error('Falha ao iniciar a partida local:', error)
      setNotice('Não foi possível carregar o histórico de cartas neste navegador.')
    } finally {
      setLoadingLocalGame(false)
    }
  }

  function startLocalTurn() {
    const currentMatch = matchRef.current
    if (currentMatch?.chaos?.phase === 'instructions') {
      if ((currentMatch.chaos.revealAt ?? 0) > Date.now()) return
      setLocalMatch(beginChaosChallenge(currentMatch))
    } else if (currentMatch) setLocalMatch(startCurrentTurn(currentMatch))
  }

  function spinLocalChaos(selected?: ChaosChallengeId) {
    const current = matchRef.current
    if (!current?.chaos || current.chaos.phase !== 'ready') return
    const choices = current.chaos.availableChallenges.filter((challenge) => challenge !== 'forbidden' || Boolean(current.turn && isChaosCardApproved(current.turn.card)))
    if (!choices.length) return
    const choice = selected ?? choices[Math.floor(Math.random() * choices.length)]!
    const next = prepareChaosChallenge(current, choice)
    if (next !== current && next.chaos) setLocalMatch({ ...next, chaos: { ...next.chaos, revealAt: Date.now() + CHAOS_SPIN_MS } })
  }

  function spinOnlineChaos(selected?: ChaosChallengeId) {
    if (!realtime || spinningChaos) return
    setSpinningChaos(true)
    const done = (error: Error | null, result: AckResult<{ selected: ChaosChallengeId }> | undefined) => {
      setSpinningChaos(false)
      if (error || !result) setNotice('Não foi possível girar a roleta.')
      else if (!result.ok) setNotice(result.error)
      else setNotice('')
    }
    if (selected && chaosDevEnabled) realtime.timeout(5000).emit('chaos:test-select', { challenge: selected }, done)
    else realtime.timeout(5000).emit('chaos:spin', done)
  }

  function selectLocalCardItem(itemIndex: number): void {
    const currentMatch = matchRef.current
    if (!currentMatch) return
    if (currentMatch.chaos?.duel && activeTeam) setLocalMatch(selectChaosDuelItem(currentMatch, activeTeam.id, itemIndex))
    else setLocalMatch(selectCurrentItem(currentMatch, itemIndex))
  }

  function resolveItem(correct: boolean, itemIndex?: number) {
    const currentMatch = matchRef.current
    if (!currentMatch) return
    if (currentMatch.chaos?.duel && activeTeam) setLocalMatch(resolveChaosDuelItem(currentMatch, activeTeam.id, correct, itemIndex))
    else setLocalMatch(resolveCurrentItem(currentMatch, correct, itemIndex))
  }

  function resolveLocalDuelItem(teamId: number, correct: boolean, itemIndex: number) {
    const currentMatch = matchRef.current
    if (currentMatch) setLocalMatch(resolveChaosDuelItem(currentMatch, teamId, correct, itemIndex))
  }

  function selectLocalDuelItem(teamId: number, itemIndex: number) {
    const currentMatch = matchRef.current
    if (currentMatch) setLocalMatch(selectChaosDuelItem(currentMatch, teamId, itemIndex))
  }

  function useLocalChaosPower(power: ChaosPowerId) {
    const current = matchRef.current
    if (current?.turn) setLocalMatch(activateChaosPower(current, current.turn.teamId, power))
  }

  function testLocalChaosPower(power: ChaosPowerId) {
    const current = matchRef.current
    if (chaosDevEnabled && current?.turn) setLocalMatch(awardChaosPower(current, current.turn.teamId, power))
  }

  function testOnlineChaosPower(power: ChaosPowerId) {
    if (!chaosDevEnabled || !realtime) return
    realtime.timeout(5000).emit('chaos:test-award', { power }, (error, result) => {
      if (error || !result) setNotice('Não foi possível preparar o teste de poder.')
      else if (!result.ok) setNotice(result.error)
      else setNotice('')
    })
  }

  function useOnlineChaosPower(power: ChaosPowerId) {
    if (!realtime) return
    realtime.timeout(5000).emit('chaos:use-power', { power }, (error, result) => {
      if (error || !result) setNotice('Não foi possível utilizar o poder. Tenta novamente.')
      else if (!result.ok) setNotice(result.error)
      else setNotice('')
    })
  }

  async function restartMatch() {
    setLoadingLocalGame(true)
    try {
      const { localCards: cards } = await import('./game/catalog.ts')
      setLoadedLocalCards(cards)
      const usedContentIds = readLocalUsedContentIds(window.localStorage, cards)
      setNotice('')
      setShownHintKey('')
      setLocalMatch(startMatch(teams, cards, { usedContentIds, ...(gameMode === 'chaos' ? { chaos: { intensity: chaosIntensity } } : {}) }), cards)
    } catch (error) {
      console.error('Falha ao reiniciar a partida local:', error)
      setNotice(error instanceof Error && error.message.includes('conteúdos inéditos')
        ? 'Todos os conteúdos deste navegador já foram usados. Nenhuma palavra será repetida; adiciona conteúdos novos para iniciar outra partida.'
        : 'Não foi possível carregar o histórico de conteúdos neste navegador.')
    } finally {
      setLoadingLocalGame(false)
    }
  }

  function changeOnlineTeam(memberId: string, teamId: number) {
    if (!realtime) return
    realtime.timeout(5000).emit('room:team', { memberId, teamId }, (error, result) => {
      if (error || !result) setNotice('A sala não respondeu à alteração da equipa.')
      else if (!result.ok) setNotice(result.error)
      else setNotice('')
    })
  }

  function kickOnlinePlayer(memberId: string): void {
    if (!realtime) return
    realtime.timeout(5000).emit('room:kick', { memberId }, (error, result) => {
      if (error || !result) setNotice('A sala não respondeu ao pedido para retirar o participante.')
      else if (!result.ok) setNotice(result.error)
      else setNotice('')
    })
  }

  function decideOnlineJoin(request: PendingJoinRequestView, approved: boolean): void {
    if (!realtime) return
    realtime.timeout(5000).emit('room:join:decide', {
      requestId: request.id,
      approved,
      teamId: request.teamId,
    }, (error, result) => {
      if (error || !result) setNotice('A sala não respondeu à decisão do pedido de entrada.')
      else if (!result.ok) setNotice(result.error)
      else setNotice('')
    })
  }

  function updateJoinRequestTeam(requestId: string, teamId: number): void {
    setPendingJoinRequests((current) => current.map((request) =>
      request.id === requestId ? { ...request, teamId } : request,
    ))
  }

  function startOnlineGame() {
    if (!realtime || preparingOnlineGame) return
    setNotice('')
    setMatchLoadTimedOut(false)
    setPreparingOnlineGame(true)
    realtime.timeout(30000).emit('match:start', (error, result) => {
      if (error || !result) {
        setPreparingOnlineGame(false)
        setNotice('O servidor não respondeu ao pedido de início.')
      } else if (!result.ok) {
        setPreparingOnlineGame(false)
        setNotice(result.error)
      }
      else {
        setPreparingOnlineGame(false)
        setNotice('')
      }
    })
  }

  function startOnlineTurn() {
    if (!realtime || turnStarting) return
    setTurnStarting(true)
    realtime.timeout(5000).emit('turn:start', (error, result) => {
      setTurnStarting(false)
      if (error || !result) setNotice('Não foi possível iniciar a jogada. Tenta novamente.')
      else if (!result.ok) setNotice(result.error)
      else setNotice('')
    })
  }

  function changeOnlineHints(enabled: boolean) {
    if (!realtime) return
    realtime.timeout(5000).emit('room:settings', { hintsEnabled: enabled }, (error, result) => {
      if (error || !result) setNotice('A sala não respondeu à alteração das pistas.')
      else if (!result.ok) setNotice(result.error)
      else setNotice('')
    })
  }

  function copyRoomCode() {
    if (!onlineRoom) return
    void copyText(onlineRoom.code).then(
      () => setNotice('Código copiado. Partilha-o com a tua equipa.'),
      () => setNotice('Não foi possível copiar o código. Podes selecioná-lo e copiá-lo manualmente.'),
    )
  }

  async function copySupportPhoneNumber() {
    try {
      await copyText(supportPhoneNumber.replace(/\s/gu, ''))
      setSupportPhoneNotice('Número copiado.')
    } catch {
      setSupportPhoneNotice('Não foi possível copiar automaticamente. Seleciona o número e copia-o manualmente.')
    }
  }

  function prepareSupportMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const message = [
      'Olá! Preciso de ajuda com o jogo MAXAKA.',
      `Assunto: ${supportSubject.trim()}`,
      `Categoria: ${supportCategory}`,
      `Descrição: ${supportDescription.trim()}`,
      supportScreenshotName ? 'Tenho uma captura de ecrã para anexar nesta conversa.' : '',
    ].filter(Boolean).join('\n')
    setPreparedSupportUrl(`https://wa.me/258845309072?text=${encodeURIComponent(message)}`)
    setSupportCenterNotice('Mensagem preparada. Abre o WhatsApp pelo link abaixo, revê e envia a mensagem. O MAXAKA não recebe nem confirma o envio.')
  }

  function selectSupportScreenshot(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    setPreparedSupportUrl('')
    if (!file) {
      setSupportScreenshotName('')
      return
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      event.target.value = ''
      setSupportScreenshotName('')
      setSupportCenterNotice('Escolhe uma imagem PNG, JPEG ou WebP com até 5 MB.')
      return
    }
    setSupportScreenshotName(file.name)
    setSupportCenterNotice('')
  }

  async function copySupportNumber(methodId: string, number: string) {
    try {
      await copyText(number)
      setCopiedSupportMethod(methodId)
      setSupportNotice('Número copiado. Obrigado por apoiares o MAXAKA!')
    } catch {
      setCopiedSupportMethod(null)
      setSupportNotice('Não foi possível copiar automaticamente. Podes selecionar e copiar o número manualmente.')
    }
  }

  function resolveOnlineItem(correct: boolean, itemIndex = onlinePrivateTurn?.itemIndex ?? 0) {
    if (!realtime) return
    realtime.timeout(5000).emit('match:resolve', { correct, itemIndex }, (error, result) => {
      if (error || !result) setNotice('O servidor não respondeu ao resultado do item.')
      else if (!result.ok) setNotice(result.error)
      else setNotice('')
    })
  }

  function selectOnlineCardItem(itemIndex: number): void {
    if (!realtime || selectingOnlineItem || itemIndex === onlineSelectedItemIndex) return
    setSelectingOnlineItem(true)
    realtime.timeout(5000).emit('match:select-item', { itemIndex }, (error, result) => {
      setSelectingOnlineItem(false)
      if (error || !result) setNotice('O servidor não respondeu à seleção do item.')
      else if (!result.ok) setNotice(result.error)
      else {
        setOnlineSelectedItemIndex(itemIndex)
        setNotice('')
      }
    })
  }

  function sendChatMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = chatDraft.trim()
    if (!text || !realtime) return
    realtime.timeout(5000).emit('chat:send', { text }, (error, result) => {
      if (error || !result) setNotice('Não foi possível enviar a mensagem.')
      else if (!result.ok) setNotice(result.error)
      else {
        setChatDraft('')
        setNotice('')
      }
    })
  }

  function leaveOnlineRoom(destination: 'mode' | 'home' = 'mode') {
    if (!realtime) {
      setScreen(destination)
      return
    }
    leavingDestinationRef.current = destination
    realtime.timeout(5000).emit('room:leave', (error, result) => {
      if (error || !result || !result.ok) {
        if (realtimeRef.current !== realtime) return
        leavingDestinationRef.current = null
        setNotice(result && !result.ok ? result.error : 'Não foi possível sair da sala.')
      }
      else {
        leavingDestinationRef.current = null
        const wasHost = onlineRoom?.hostId === myOnlineMemberId
        sessionStorage.removeItem('maxaka.session')
        sessionStorage.removeItem('maxaka.member')
        sessionStorage.removeItem('maxaka.server')
        setOnlineRoom(null)
        setOnlineMatch(null)
        setPrivateTurn(null)
        setPendingJoinRequests([])
        setMyOnlineMemberId('')
        setScreen(destination)
        setNotice(wasHost ? 'O anfitrião encerrou a sala. A partida terminou e todos os jogadores foram retirados da sala.' : '')
      }
    })
  }

  function goBack() {
    setNotice('')
    if (screen === 'profile') setScreen('mode')
    else if (screen === 'mode') openGameModes()
    else if (screen === 'game-mode' || screen === 'help' || screen === 'credits' || screen === 'support' || screen === 'helpdesk') goHome()
    else if (screen === 'setup') setScreen('mode')
    else if (screen === 'match') setScreen('setup')
    else if (screen === 'online-room' || screen === 'online-match') leaveOnlineRoom()
    else goHome()
  }

  return (
    <main className={`app-shell ${screen === 'home' ? 'app-shell-home' : ''}`}>
      {screen === 'match' && match?.status === 'finished' && match.endReason === 'winner' && match.winnerTeamId !== null && (
        <VictoryCelebration
          ranking={rankTeams(match.teams, match.winnerTeamId)}
          totalCorrectAnswers={match.teams.reduce((sum, team) => sum + team.correctAnswers, 0)}
          canRestart={!loadingLocalGame}
          restarting={loadingLocalGame}
          notice={notice}
          online={false}
          onRestart={() => { void restartMatch() }}
          onLobby={() => setScreen('setup')}
          onMenu={goHome}
        />
      )}
      {screen === 'online-match' && onlineMatch?.status === 'finished' && onlineMatch.endReason === 'winner' && onlineMatch.ranking && onlineMatch.totalCorrectAnswers !== undefined && onlineRoom && (
        <VictoryCelebration
          ranking={onlineMatch.ranking}
          totalCorrectAnswers={onlineMatch.totalCorrectAnswers}
          canRestart={onlineRoom.hostId === myOnlineMemberId && !preparingOnlineGame}
          restarting={preparingOnlineGame}
          notice={notice}
          online
          onRestart={startOnlineGame}
          onLobby={() => setScreen('online-room')}
          onMenu={() => leaveOnlineRoom('home')}
        />
      )}
      {(preparingOnlineGame || (screen === 'online-match' && onlineRoom && !onlineMatch && realtime?.connected && !matchLoadTimedOut)) && (
        <div className="online-start-overlay" role="status" aria-live="polite">
          <div className="online-start-card">
            <span className="online-start-badge" aria-hidden="true"><Sparkles size={28} /></span>
            <span className="online-start-kicker">MAXAKA ONLINE</span>
            <h1>A preparar a partida<span>…</span></h1>
            <p>Estamos a preparar as cartas e a reunir as equipas.</p>
            <div className="online-start-progress" aria-hidden="true"><span /><span /><span /></div>
            <small>Já falta pouco para começar!</small>
          </div>
        </div>
      )}
      <header className={`topbar ${screen === 'home' ? 'topbar-home' : ''}`}>
        <button className="brand" type="button" onClick={goHome} aria-label="MAXAKA, menu principal">
          <span className="brand-mark" aria-hidden="true">M</span>
          <span>MAXAKA</span>
        </button>
        {screen === 'home' ? (
          <nav className={`home-nav ${activeHomeSection !== 'home' ? 'home-nav-section-active' : ''}`} aria-label="Navegação principal">
            <button className={`home-nav-link ${activeHomeSection === 'home' ? 'home-nav-active' : ''}`} type="button" aria-current={activeHomeSection === 'home' ? 'page' : undefined} onClick={goHome}>HOME</button>
            <button className={`home-nav-link home-nav-secondary ${activeHomeSection === 'home-modes' ? 'home-nav-active' : ''}`} type="button" aria-current={activeHomeSection === 'home-modes' ? 'location' : undefined} onClick={() => scrollToHomeSection('home-modes')}>MODOS</button>
            <button className={`home-nav-link home-nav-secondary ${activeHomeSection === 'home-how-to-play' ? 'home-nav-active' : ''}`} type="button" aria-current={activeHomeSection === 'home-how-to-play' ? 'location' : undefined} onClick={() => scrollToHomeSection('home-how-to-play')}>COMO JOGAR</button>
            <button className="home-nav-link home-nav-cta" type="button" onClick={() => openGameModes()}>JOGAR <ArrowUpRight size={14} aria-hidden="true" /></button>
          </nav>
        ) : (
          <div className="topbar-right">
            <button className="icon-button help-button" type="button" onClick={() => setScreen('help')} aria-label="Ajuda"><CircleHelp size={18} aria-hidden="true" /></button>
          </div>
        )}
      </header>

      <div className="page-content">
        {screen !== 'home' && (
          <button className="back-link" type="button" onClick={goBack}>
          <ArrowRight className="back-link-icon" size={16} aria-hidden="true" /> Voltar
          </button>
        )}
        {onlineRoom && realtime && myOnlineMemberId && (screen === 'online-room' || screen === 'online-match') && (
          <Suspense fallback={<p className="media-loading" role="status"><LoaderCircle className="spin" size={16} aria-hidden="true" /> A preparar a área de comunicação…</p>}>
            <RoomMedia
              socket={realtime}
              memberId={myOnlineMemberId}
              avatar={onlineRoom.members.find((member) => member.id === myOnlineMemberId)?.avatar ?? avatar}
              isHost={onlineRoom.hostId === myOnlineMemberId}
              roomStatus={onlineRoom.status}
              settings={onlineRoom.mediaSettings}
            />
          </Suspense>
        )}

        {screen === 'home' && (
          <div className="home-screen" role="region" aria-labelledby="home-title">
            <section className="home-hero" aria-labelledby="home-title">
              <div className="home-hero-inner">
                <div className="home-hero-copy" data-reveal>
                  <span className="home-ribbon"><Sparkles size={15} aria-hidden="true" /> A DIVERSÃO VEM PRIMEIRO</span>
                  <h1 id="home-title" className="home-hero-title">MAXA<span>KA</span></h1>
                  <p className="home-hero-description">Um jogo de palavras e pistas para jogar em <span className="home-accent-gold">equipa</span>, no mesmo <span className="home-accent-orange">telemóvel</span> ou numa <span className="home-accent-orange">sala online</span>.</p>
                  <div className="home-hero-actions">
                    <button className="home-button home-button-primary" type="button" onClick={() => openGameModes()}>VAMOS JOGAR <ArrowUpRight size={17} aria-hidden="true" /></button>
                    <button className="home-button home-button-quiet" type="button" onClick={() => scrollToHomeSection('home-how-to-play')}><CircleHelp size={17} aria-hidden="true" /> COMO JOGAR</button>
                  </div>
                  <div className="home-hero-meta"><span><Users size={15} aria-hidden="true" /> JOGA EM <strong className="home-accent-gold">EQUIPA</strong></span><span>30 SEGUNDOS POR RONDA</span></div>
                </div>

                <div
                  className="home-hero-art"
                  data-reveal
                  aria-hidden="true"
                  onPointerMove={(event) => {
                    if (event.pointerType === 'touch' && event.buttons === 0) return
                    updateHeroArtPointer(event.currentTarget, event.clientX, event.clientY)
                  }}
                  onPointerDown={(event) => {
                    event.currentTarget.dataset.pointerActive = 'true'
                    event.currentTarget.setPointerCapture(event.pointerId)
                  }}
                  onPointerUp={(event) => {
                    delete event.currentTarget.dataset.pointerActive
                    if (event.pointerType === 'touch') resetHeroArtPointer(event.currentTarget)
                  }}
                  onPointerLeave={(event) => {
                    if (event.pointerType === 'touch' && event.buttons !== 0) return
                    delete event.currentTarget.dataset.pointerActive
                    resetHeroArtPointer(event.currentTarget)
                  }}
                  onPointerCancel={(event) => {
                    delete event.currentTarget.dataset.pointerActive
                    resetHeroArtPointer(event.currentTarget)
                  }}
                >
                  <div className="home-art-spark home-art-spark-one" data-pointer-depth="-1.1"><Sparkles size={28} /></div>
                  <div className="home-art-spark home-art-spark-two" data-pointer-depth="1.2"><Sparkles size={19} /></div>
                  <div className="home-art-card" data-pointer-depth="0.35">
                    <div className="home-art-card-top"><span>MAXAKA · CARTA 01</span><span>30s</span></div>
                    <div className="home-art-bulb" data-pointer-depth="0.75"><Lightbulb size={66} strokeWidth={2.2} /></div>
                    <strong>ACERTA<br />E AVANÇA!</strong>
                    <div className="home-art-card-bottom"><span>PISTA 1/5</span><span className="home-art-progress"><i /><i /><i /><i /><i /></span></div>
                  </div>
                  <div className="home-art-flag" data-pointer-depth="-0.8"><Flag size={25} /></div>
                  <div className="home-art-question" data-pointer-depth="1.3">?</div>
                </div>
              </div>
            </section>

            <section className="home-entry-section" id="home-modes" aria-labelledby="home-entry-title">
              <div className="home-section-heading" data-reveal>
                <span className="home-section-kicker">ESCOLHE A TUA JOGADA</span>
                <h2 id="home-entry-title">JOGA À TUA <span>MANEIRA.</span></h2>
              </div>
              <div className="home-entry-grid">
                <article className="home-entry-card home-entry-card-light" data-reveal>
                  <div className="home-entry-card-top"><span>01 · PRIMEIRA VEZ?</span><Lightbulb size={22} aria-hidden="true" /></div>
                  <h3>APRENDE<br />O JOGO.</h3>
                  <p>Vê as regras e prepara a tua primeira ronda.</p>
                  <button className="home-card-action home-card-action-dark" type="button" onClick={() => setScreen('help')}>VER COMO JOGAR <ArrowUpRight size={16} aria-hidden="true" /></button>
                </article>
                <article className="home-entry-card home-entry-card-dark" data-reveal>
                  <div className="home-entry-card-top"><span>02 · TODOS JUNTOS</span><Smartphone size={22} aria-hidden="true" /></div>
                  <h3>JOGA EM<br /><span className="home-accent-gold">EQUIPA.</span></h3>
                  <p>Passa o <span className="home-accent-orange">telemóvel</span> e joga à volta da mesa.</p>
                  <button className="home-card-action home-card-action-light" type="button" onClick={() => openGameModes('local')}>JOGAR LOCAL <ArrowUpRight size={16} aria-hidden="true" /></button>
                </article>
                <article className="home-entry-card home-entry-card-orange" data-reveal>
                  <div className="home-entry-card-top"><span>03 · À DISTÂNCIA</span><Globe size={22} aria-hidden="true" /></div>
                  <h3>JUNTA-TE<br />À SALA.</h3>
                  <p>Cria uma sala privada ou entra com um código.</p>
                  <div className="home-entry-online-actions">
                    <button className="home-card-action home-card-action-dark" type="button" onClick={() => openGameModes('create')}>CRIAR SALA <ArrowUpRight size={16} aria-hidden="true" /></button>
                    <button className="home-entry-join" type="button" onClick={() => beginOnline('join')}>TENHO UM CÓDIGO</button>
                  </div>
                </article>
              </div>
            </section>

            <section className="home-howto" id="home-how-to-play" aria-labelledby="home-howto-title">
              <div className="home-howto-inner">
                <div className="home-howto-heading" data-reveal>
                  <span className="home-section-kicker">REGRAS RÁPIDAS</span>
                  <h2 id="home-howto-title">COMO <span>JOGAR?</span></h2>
                  <p>Dá pistas, descobre palavras e ajuda a tua equipa a chegar à meta.</p>
                </div>
                <ol className="home-howto-steps">
                  <li data-reveal><span className="home-step-number">01</span><Lightbulb size={27} aria-hidden="true" /><h3>DÁ PISTAS</h3><p>Explica os itens da carta para a tua equipa os adivinhar.</p></li>
                  <li data-reveal><span className="home-step-number">02</span><Users size={27} aria-hidden="true" /><h3>ACERTA EM 30S</h3><p>Trabalhem juntos e descubram o maior número de itens.</p></li>
                  <li data-reveal><span className="home-step-number">03</span><Flag size={27} aria-hidden="true" /><h3>AVANÇA</h3><p>Cada acerto move a equipa uma casa. Chega primeiro à meta.</p></li>
                </ol>
              </div>
            </section>

            <section className="home-final-cta" data-reveal aria-labelledby="home-final-title">
              <div className="home-final-copy"><span className="home-section-kicker">A PRÓXIMA JOGADA É TUA</span><h2 id="home-final-title">CHAMA A MALTA.<br /><span>VAMOS JOGAR.</span></h2></div>
              <button className="home-button home-button-primary" type="button" onClick={() => openGameModes()}>ESCOLHER MODO <ArrowUpRight size={17} aria-hidden="true" /></button>
              <Sparkles className="home-final-spark" size={38} aria-hidden="true" />
            </section>

          </div>
        )}

        {screen === 'game-mode' && (
          <section className="content-section game-mode-section" aria-labelledby="game-mode-title">
            <span className="eyebrow">ESCOLHE A TUA EXPERIÊNCIA</span>
            <h1 id="game-mode-title">Como vamos <span>jogar?</span></h1>
            <div className="game-mode-grid">
              <article className="game-mode-card game-mode-classic">
                <div className="game-mode-art" aria-hidden="true"><Layers size={32} /><Flag size={25} /><span>30s</span></div>
                <p className="game-mode-kicker">O jogo original.</p>
                <h2>MAXAKA CLÁSSICO</h2>
                <p>30 segundos. Cinco conteúdos. Uma corrida até à vitória.</p>
                <button className="button button-primary" type="button" onClick={() => chooseGameMode('classic')}>JOGAR CLÁSSICO <ArrowUpRight size={17} aria-hidden="true" /></button>
              </article>
              <article className="game-mode-card game-mode-chaos">
                <div className="game-mode-art" aria-hidden="true"><Zap size={34} /><Sparkles size={26} /><span>?</span></div>
                <p className="game-mode-kicker">Espera o inesperado.</p>
                <h2>MAXAKA CAOS</h2>
                <p>Desafios, poderes, duelos e surpresas a cada partida.</p>
                <button className="button button-secondary" type="button" onClick={() => chooseGameMode('chaos')} aria-describedby="chaos-progress">JOGAR CAOS</button>
                <small id="chaos-progress">Disponível em partidas locais e online.</small>
              </article>
            </div>
          </section>
        )}

        {screen === 'mode' && (
          <section className="content-section mode-section">
            <h1 className="mode-menu-heading">MENU</h1>
            <div className="mode-grid">
              <button className="mode-card mode-card-active" type="button" onClick={beginProfile} aria-label="Jogar em equipa no mesmo telemóvel">
                <span className="mode-icon"><Users size={25} aria-hidden="true" /></span>
                <strong>Jogar em equipa</strong>
                <span className="mode-card-cta">Organizar equipas <ArrowUpRight size={17} aria-hidden="true" /></span>
              </button>
              <button className="mode-card mode-card-active" type="button" onClick={() => beginOnline('create')} aria-label="Criar sala online">
                <span className="mode-icon"><Globe size={25} aria-hidden="true" /></span>
                <strong>Criar sala</strong>
                <span className="mode-card-cta">Gerar código <ArrowUpRight size={17} aria-hidden="true" /></span>
              </button>
              <button className="mode-card mode-card-active" type="button" onClick={() => beginOnline('join')} aria-label="Entrar numa sala com código">
                <span className="mode-icon"><KeyRound size={25} aria-hidden="true" /></span>
                <strong>Entrar numa sala</strong>
                <span className="mode-card-cta">Introduzir código <ArrowUpRight size={17} aria-hidden="true" /></span>
              </button>
            </div>
          </section>
        )}

        {screen === 'profile' && (
          <section className="content-section narrow-section">
            <div className="section-heading">
              <h1>Escolhe o teu <span>nome.</span></h1>
            </div>
            <form className="profile-panel" onSubmit={continueFromProfile}>
              <label htmlFor="player-name">Nome</label>
              <input id="player-name" autoComplete="nickname" maxLength={24} value={playerName} onChange={(event) => setPlayerName(event.target.value)} placeholder="Ex.: Amélia" />
              {onlineAction === 'join' && (
                <>
                  <label htmlFor="room-code">Código da sala</label>
                  <input id="room-code" className="room-code-input" autoComplete="off" maxLength={6} value={roomCode} onChange={(event) => setRoomCode(event.target.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/gu, ''))} placeholder="EX. MXK482" />
                  <div className="field-caption">O código tem seis caracteres</div>
                  <label htmlFor="join-team">Equipa em que queres jogar</label>
                  <select id="join-team" className="team-count-select" value={joinTeamId ?? ''} onChange={(event) => setJoinTeamId(event.target.value ? Number(event.target.value) : undefined)}>
                    <option value="">Distribuição automática</option>
                    {[1, 2, 3, 4, 5].map((teamId) => <option key={teamId} value={teamId}>Equipa {teamId}</option>)}
                  </select>
                </>
              )}
              {onlineAction === 'create' && (
                <>
                  <label htmlFor="online-team-count">Número de equipas</label>
                  <select id="online-team-count" className="team-count-select" value={teamCount} onChange={(event) => setTeamCount(Number(event.target.value))}>
                    {[2, 3, 4, 5].map((count) => <option key={count} value={count}>{count} equipas</option>)}
                  </select>
                  <div className="field-caption">Cada equipa precisa de 2 a 6 participantes antes do início</div>
                  {gameMode === 'chaos' && <><label htmlFor="online-chaos-intensity">Intensidade do Caos</label><select id="online-chaos-intensity" className="team-count-select" value={chaosIntensity} onChange={(event) => setChaosIntensity(event.target.value as ChaosIntensity)}><option value="leve">Caos leve</option><option value="normal">Caos normal</option><option value="extremo">Caos extremo</option></select></>}
                  <HintSetting enabled={createHintsEnabled} onChange={setCreateHintsEnabled} />
                  <span className="field-label">Regras de comunicação da sala</span>
                  <div className="create-room-settings">
                    {([
                      ['audioEnabled', 'Permitir áudio'],
                      ['textChatEnabled', 'Permitir chat de texto'],
                      ['mimeEnabled', 'Permitir mímica'],
                    ] as const).map(([setting, label]) => (
                      <label className="create-room-setting" key={setting}>
                        <input
                          type="checkbox"
                          checked={createRoomSettings[setting]}
                          onChange={(event) => setCreateRoomSettings((current) => ({ ...current, [setting]: event.target.checked }))}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </>
              )}
              <span className="field-label">Escolhe o teu avatar</span>
              <div className="avatar-preview" aria-live="polite">
                <PlayerAvatar avatar={avatar} name={playerName} className="avatar-preview-image" />
                <span><strong>{avatarOptions.find((item) => item.id === avatar)?.name ?? 'Avatar escolhido'}</strong><small>Pré-visualização</small></span>
              </div>
              <div className="avatar-categories" role="group" aria-label="Categorias de avatares">
                {avatarCategories.map((category) => (
                  <button
                    className={`avatar-category ${avatarCategoryId === category.id ? 'avatar-category-selected' : ''}`}
                    key={category.id}
                    type="button"
                    aria-pressed={avatarCategoryId === category.id}
                    onClick={() => setAvatarCategoryId(category.id)}
                  >
                    {category.label}
                  </button>
                ))}
              </div>
              <div className="avatar-picker" role="group" aria-label={`Avatares: ${selectedAvatarCategory.label}`}>
                {selectedAvatarCategory.avatars.map((item) => (
                  <button
                    className={`avatar-choice ${avatar === item.id ? 'selected' : ''}`}
                    key={item.id}
                    type="button"
                    aria-label={`Avatar ${item.name}`}
                    title={item.name}
                    aria-pressed={avatar === item.id}
                    onClick={() => { setAvatar(item.id); setAvatarNotice('') }}
                  >
                    <PlayerAvatar avatar={item.id} name={item.name} />
                  </button>
                ))}
              </div>
              {avatarNotice && <p className="avatar-notice" role="status">{avatarNotice}</p>}
              {notice && <p className="notice" role="status">{notice}</p>}
              <button className="button button-primary button-wide" type="submit">{onlineAction === 'create' ? 'Criar sala' : onlineAction === 'join' ? 'Pedir para entrar' : 'Continuar'} <ArrowRight size={17} aria-hidden="true" /></button>
            </form>
          </section>
        )}

        {screen === 'setup' && (
          <section className="content-section setup-section">
            <div className="section-heading">
              <span className="eyebrow">PARTIDA LOCAL · UM SÓ TELEMÓVEL</span>
              <h1>Forma as <span>equipas.</span></h1>
            </div>
            <div className="local-device-guide">
              <Smartphone size={22} aria-hidden="true" />
              <span><strong>{localPlayerCount} {localPlayerCount === 1 ? 'participante adicionado' : 'participantes adicionados'}</strong><small>Adiciona pelo menos duas pessoas por equipa e passa este telemóvel entre turnos.</small></span>
              <span className="local-player-target">{suggestedLocalPlayerCount} pessoas</span>
            </div>
            <div className="setup-toolbar">
              <label htmlFor="team-count">Número de equipas</label>
              <select id="team-count" value={teamCount} onChange={(event) => changeTeamCount(Number(event.target.value))}>
                {[2, 3, 4, 5].map((count) => <option key={count} value={count}>{count} equipas</option>)}
              </select>
              <span className="setup-note">Cada equipa: 2–6 jogadores</span>
              {gameMode === 'chaos' && <><label htmlFor="local-chaos-intensity">Intensidade do Caos</label><select id="local-chaos-intensity" value={chaosIntensity} onChange={(event) => setChaosIntensity(event.target.value as ChaosIntensity)}><option value="leve">Caos leve</option><option value="normal">Caos normal</option><option value="extremo">Caos extremo</option></select></>}
            </div>
            <div className="teams-grid">
              {teams.map((team) => (
                <article className={`team-card team-${team.color} ${selectedTeam === team.id ? 'team-selected' : ''}`} key={team.id}>
                  <button className="team-select" type="button" onClick={() => setSelectedTeam(team.id)} aria-pressed={selectedTeam === team.id}>
                    <span className="team-token">{team.id}</span>
                    <span><strong>{team.name}</strong><small>{team.members.length} {team.members.length === 1 ? 'jogador' : 'jogadores'}</small></span>
                    {selectedTeam === team.id && <Check className="selected-mark" size={17} aria-hidden="true" />}
                  </button>
                  <ul className="member-list">
                    {team.members.map((member) => (
                      <li className="member" key={member.id}>
                        <PlayerAvatar avatar={member.avatar} name={member.name} className="member-avatar" />
                        <span className="member-name">{member.name}</span>
                        {teams.length > 1 && team.members.length > 2 && (
                          <select aria-label={`Mover ${member.name} para outra equipa`} value={team.id} onChange={(event) => movePlayer(member.id, Number(event.target.value))}>
                            {teams.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                          </select>
                        )}
                        {member.id !== currentPlayer.id && <button className="remove-player-button" type="button" onClick={() => removeLocalPlayer(member.id)} aria-label={`Retirar ${member.name} da equipa`}><X size={16} aria-hidden="true" /></button>}
                      </li>
                    ))}
                  </ul>
                  <form className="add-player-form" onSubmit={(event) => { event.preventDefault(); addLocalPlayer(team.id) }}>
                    <label className="visually-hidden" htmlFor={`local-player-${team.id}`}>Nome do participante para a Equipa {team.id}</label>
                    <input id={`local-player-${team.id}`} maxLength={24} value={localPlayerDrafts[team.id] ?? ''} onChange={(event) => setLocalPlayerDrafts((current) => ({ ...current, [team.id]: event.target.value }))} placeholder="Nome do participante" disabled={team.members.length >= 6} />
                    <button className="add-player-button" type="submit" disabled={team.members.length >= 6} aria-label={`Adicionar participante à Equipa ${team.id}`}><UserPlus size={17} aria-hidden="true" /></button>
                  </form>
                </article>
              ))}
            </div>
            <div className="setup-footer">
              <span className="section-footnote"><span className="status-dot" /> Cada equipa precisa de 2 a 6 pessoas.</span>
              <button className="button button-primary" type="button" onClick={() => void startDemo()} disabled={!canStartDemo || loadingLocalGame}>{loadingLocalGame ? <><LoaderCircle className="spin" size={16} aria-hidden="true" /> A carregar cartas…</> : <>Começar partida <ArrowRight size={17} aria-hidden="true" /></>}</button>
            </div>
            {notice && <p className="notice" role="status">{notice}</p>}
          </section>
        )}

        {screen === 'match' && (
          <section className="content-section match-section">
            {match && activeTeam && (match.status === 'finished' || match.turn) && (
              <>
                {match.status === 'finished' ? (
                  <div className="winner-banner" role="status">
                    <Trophy className="winner-trophy" size={32} aria-hidden="true" />
                    <div><span className="eyebrow">FIM DA PARTIDA</span><h1>{match.endReason === 'cards-exhausted' ? 'Conteúdos esgotados' : `${localWinner?.name ?? 'Partida terminada'} venceu!`}</h1>{match.endReason === 'cards-exhausted' && <p>Todos os conteúdos disponíveis neste navegador já foram usados. Nenhuma palavra será repetida; adiciona conteúdos novos para continuar.</p>}</div>
                    <button className="button button-primary" type="button" onClick={restartMatch}>Jogar novamente <ArrowRight size={17} aria-hidden="true" /></button>
                  </div>
                ) : (
                  <div className="match-header">
                    <div><span className="eyebrow">PARTIDA LOCAL · {match.chaos ? `CAOS ${match.chaos.intensity.toLocaleUpperCase('pt-PT')}` : 'REGRAS EM EXECUÇÃO'}</span><h1>É hora de <span>jogar!</span></h1></div>
                    <RoundClock secondsLeft={match.secondsLeft} active={match.turnStatus === 'active'} expiredAt={localExpiredAt} duration={match.chaos?.clockLimit ?? 30} frozen={(match.chaos?.frozenSeconds ?? 0) > 0} />
                  </div>
                )}
                {match.status === 'playing' && localWinnerInProgress && localWinner && (
                  <div className="winner-banner winner-banner-inline" role="status">
                    <Trophy className="winner-trophy" size={32} aria-hidden="true" />
                    <div><span className="eyebrow">LÍDER DA PARTIDA</span><h1>{localWinner.name} <span>já está à frente</span></h1></div>
                  </div>
                )}
                {match.status === 'playing' && activeTurn && (
                  <div className="turn-banner">
                    <span className={`team-token team-token-${activeTeam.color}`}>{activeTeam.id}</span>
                    <div><small>VEZ DA</small><strong>{activeTeam.name}</strong></div>
                    <span className="turn-role">JOGADOR DA VEZ: {activeLocalPlayer?.name ?? 'Participante'}</span>
                    <span className="turn-card-count">CARTA {Math.min(5, activeTurn.itemIndex + 1)} / 5</span>
                  </div>
                )}
                {match.status === 'playing' && match.chaos?.lastEvent && <ChaosEventNotice key={match.chaos.lastEvent.id} teamId={match.chaos.lastEvent.teamId} label={match.chaos.lastEvent.label} />}
                {match.status === 'playing' && activeTurn && (
                  <div className={`match-layout ${match.chaos ? 'chaos-match-layout' : ''}`}>
                    <div className={`preview-card active-game-card ${activeTurn.role === 'human-gives' ? 'giver-card' : ''}`}>
                      {match.turnStatus === 'waiting' ? (
                        <div className="local-turn-ready" aria-live="polite">
                          {activeLocalPlayer && <PlayerAvatar avatar={activeLocalPlayer.avatar} name={activeLocalPlayer.name} className="local-turn-player-avatar" />}
                          <span className="local-turn-ready-label">JOGADOR DA VEZ</span>
                          <strong className="local-turn-player-name">{activeLocalPlayer?.name ?? 'Participante'}</strong>
                          {match.chaos?.phase === 'memory' ? <><p>Memoriza a carta: {match.chaos.memorySeconds} segundos.</p><div className="giver-word-list chaos-memory-list">{activeTurn.card.items.map((item) => <div className="giver-word" key={item.id}><strong>{item.word}</strong></div>)}</div></> : <><p>Prepara-te para dar pistas à {activeTeam.name}. A carta só aparece depois de iniciares.</p>{match.chaos ? <ChaosWheel challenge={match.chaos.challenge} phase={match.chaos.phase} choices={localChaosChoices} revealAt={match.chaos.revealAt} required={(match.chaos.pendingWheels[activeTeam.id] ?? 0) > 0} canControl onSpin={() => spinLocalChaos()} onStart={startLocalTurn} onTest={spinLocalChaos} /> : <button className="button button-primary button-start-turn" type="button" onClick={startLocalTurn}>START — INICIAR JOGADA <ArrowRight size={17} aria-hidden="true" /></button>}</>}
                        </div>
                      ) : (
                        <>
                          <div className="preview-card-top">
                            <span>CARTA · {activeTurn.card.category.toLocaleUpperCase('pt-PT')}</span>
                            <span>{activeTurn.itemIndex + 1} / 5</span>
                          </div>
                          {match.chaos?.challenge && <p className="chaos-active-challenge"><strong>{chaosChallenges.find((entry) => entry.id === match.chaos?.challenge)?.name}:</strong> {chaosChallenges.find((entry) => entry.id === match.chaos?.challenge)?.description}</p>}
                          {match.chaos?.challenge === 'forbidden' && <p className="chaos-forbidden"><strong>Não podes dizer:</strong> {forbiddenWordsForCardItem(activeTurn.card, activeTurn.itemIndex)?.join(' · ')}</p>}
                          {match.chaos?.hintItemIndex === activeTurn.itemIndex && chaosHintForCardItem(activeTurn.card, activeTurn.itemIndex) && <p className="chaos-extra-hint"><strong>Pista extra:</strong> {chaosHintForCardItem(activeTurn.card, activeTurn.itemIndex)}</p>}
                          <div className="giver-word-list">
                            {activeTurn.card.items.map((item, index) => (
                              <button
                                className={`giver-word ${activeTurn.results[index] !== 'pending' ? 'giver-word-done' : ''} ${index === activeTurn.itemIndex ? 'giver-word-current' : ''}`}
                                key={`${activeTurn.card.id}-${item.word}`}
                                type="button"
                                disabled={activeTurn.results[index] !== 'pending'}
                                aria-pressed={index === activeTurn.itemIndex}
                                onClick={() => selectLocalCardItem(index)}
                              >
                                <span>{activeTurn.results[index] === 'correct' ? <Check size={15} aria-label="Acertou" /> : activeTurn.results[index] === 'skipped' ? <ArrowRight size={15} aria-label="Passou" /> : String(index + 1).padStart(2, '0')}</span>
                                <strong>{match.chaos?.challenge === 'memory' ? `Conteúdo ${index + 1}` : item.word}</strong>
                              </button>
                            ))}
                          </div>
                          <p>Escolhe qualquer item por posição. Dá pistas sem dizer a palavra e marca o resultado.</p>
                          <div className="game-actions">
                            <button className="button button-secondary skip-button" type="button" disabled={activeTurn.itemIndex >= 5} onClick={() => resolveItem(false, activeTurn.itemIndex)}>Passar <ArrowRight size={17} aria-hidden="true" /></button>
                            <button className="button button-primary correct-action" type="button" disabled={activeTurn.itemIndex >= 5} onClick={() => resolveItem(true, activeTurn.itemIndex)}>A equipa acertou <Check size={17} aria-hidden="true" /></button>
                          </div>
                          {localDuel && localDuelOpponent && (
                            <section className="chaos-duel-panel" aria-label="Carta da equipa adversária no duelo">
                              <p className="chaos-active-challenge"><strong>Duelo simultâneo · {localDuelOpponent.name}</strong> · {localDuel.opponentResults.filter((result) => result === 'correct').length}/5 acertos</p>
                              <div className="giver-word-list">
                                {localDuel.opponentCard.items.map((item, index) => (
                                  <button className={`giver-word ${localDuel.opponentResults[index] !== 'pending' ? 'giver-word-done' : ''} ${index === localDuel.opponentItemIndex ? 'giver-word-current' : ''}`} key={`${localDuel.opponentCard.id}-${item.id}`} type="button" disabled={localDuel.opponentResults[index] !== 'pending'} aria-pressed={index === localDuel.opponentItemIndex} onClick={() => selectLocalDuelItem(localDuelOpponent.id, index)}>
                                    <span>{localDuel.opponentResults[index] === 'correct' ? <Check size={15} aria-label="Acertou" /> : localDuel.opponentResults[index] === 'skipped' ? <ArrowRight size={15} aria-label="Passou" /> : String(index + 1).padStart(2, '0')}</span><strong>{item.word}</strong>
                                  </button>
                                ))}
                              </div>
                              <div className="game-actions">
                                <button className="button button-secondary skip-button" type="button" disabled={localDuel.opponentItemIndex >= 5} onClick={() => resolveLocalDuelItem(localDuelOpponent.id, false, localDuel.opponentItemIndex)}>Passar</button>
                                <button className="button button-primary correct-action" type="button" disabled={localDuel.opponentItemIndex >= 5} onClick={() => resolveLocalDuelItem(localDuelOpponent.id, true, localDuel.opponentItemIndex)}>A equipa adversária acertou <Check size={17} aria-hidden="true" /></button>
                              </div>
                            </section>
                          )}
                        </>
                      )}
                    </div>
                    <div className="board-panel live-board-panel">
                      <div className="board-panel-heading"><div><span className="eyebrow">TABULEIRO · META NA CASA {match.boardLength}</span><strong>Corrida até à meta</strong></div><Flag className="finish-flag" size={20} aria-hidden="true" /></div>
                      <BoardTrack teams={match.teams} boardLength={match.boardLength} activeTeamId={activeTeam.id} chaosIntensity={match.chaos?.intensity} enabledChallenges={match.chaos?.availableChallenges} />
                      {match.chaos && <ChaosPowers inventory={match.chaos.inventory[activeTeam.id] ?? []} canUse={match.turnStatus === 'active' && !match.chaos.duel && !match.chaos.powerUsed} canReplace={match.turnStatus === 'waiting' && match.chaos.phase === 'ready' && !match.chaos.powerUsed && match.nextCardIndex < match.deck.length} canLifeline={Boolean(activeTurn && chaosHintForCardItem(activeTurn.card, activeTurn.itemIndex))} onUse={useLocalChaosPower} onTestGrant={chaosDevEnabled ? testLocalChaosPower : undefined} />}
                      {match.chaos && <ChaosAchievements achievements={match.chaos.achievements[activeTeam.id] ?? []} history={localChaosAchievementHistory} />}
                      <div className="team-score-list">
                        {match.teams.map((team) => <div className={`score-row score-${team.color} ${team.id === activeTeam.id ? 'score-active' : ''}`} key={team.id}><span className="score-dot" /><span className="score-team-info"><span>{team.name}</span><span className="score-members">{team.members.map((member) => <PlayerAvatar key={member.id} avatar={member.avatar} name={member.name} className="score-member-avatar" />)}</span></span><strong>{team.position} / {match.boardLength}{(match.chaos?.shields[team.id] ?? 0) > 0 ? ` · Escudos ${match.chaos!.shields[team.id]}` : ''}</strong></div>)}
                      </div>
                    </div>
                  </div>
                )}
                {match.status === 'finished' && (
                  <>
                    <RoundClock secondsLeft={0} active={false} expiredAt={localExpiredAt} hideWhenIdle />
                    <div className="board-panel live-board-panel">
                      <div className="board-panel-heading"><div><span className="eyebrow">TABULEIRO FINAL · META NA CASA {match.boardLength}</span><strong>Corrida até à meta</strong></div><Flag className="finish-flag" size={20} aria-hidden="true" /></div>
                      <BoardTrack teams={match.teams} boardLength={match.boardLength} activeTeamId={match.winnerTeamId ?? 0} />
                    </div>
                    <div className="final-scores">
                      {[...match.teams].sort((left, right) => right.position - left.position).map((team, index) => <div className={`final-score score-${team.color}`} key={team.id}><span>{index + 1}.</span><strong>{team.name}</strong><span>{team.position} casas</span></div>)}
                    </div>
                  </>
                )}
                <div className="match-footer">
                  <span>Falar, escrever e fazer mímica são permitidos. Cada acerto avança uma casa; passar não avança.</span>
                  <button className="button button-secondary" type="button" onClick={() => setScreen('setup')}>Terminar partida</button>
                </div>
              </>
            )}
          </section>
        )}

        {screen === 'online-room' && onlineRoom && (
          <section className="content-section setup-section online-section">
            <div className="online-room-header">
              <div>
                <span className="eyebrow">SALA ONLINE · {onlineRoom.gameMode === 'chaos' ? `CAOS ${(onlineRoom.chaosIntensity ?? 'normal').toLocaleUpperCase('pt-PT')} · ` : ''}{onlineRoom.status === 'open' ? 'À ESPERA DA EQUIPA' : 'PARTIDA EM CURSO'}</span>
                <h1>Junta a tua <span>equipa.</span></h1>
                <p>Partilha este código para os outros jogadores entrarem.</p>
              </div>
              <button className="room-code-card" type="button" onClick={copyRoomCode} aria-label={`Copiar código ${onlineRoom.code}`}>
                <small>CÓDIGO DA SALA</small><strong>{onlineRoom.code}</strong><span>Copiar código <Copy size={15} aria-hidden="true" /></span>
              </button>
            </div>
            <div className="online-layout">
              <div className="online-teams">
                <div className="setup-toolbar">
                  <strong>Equipas</strong><span className="setup-note">{onlineRoom.members.length} participantes · {onlineRoom.teamCount} equipas</span>
                </div>
                <HintSetting
                  enabled={onlineRoom.hintsEnabled}
                  onChange={changeOnlineHints}
                  disabled={onlineRoom.status !== 'open' || onlineRoom.hostId !== myOnlineMemberId}
                  description={onlineRoom.status === 'open'
                    ? onlineRoom.hostId === myOnlineMemberId
                      ? onlineRoom.hintsEnabled ? 'Os jogadores poderão ver pistas durante a partida.' : 'Nenhuma pista será apresentada durante a partida.'
                      : `O anfitrião escolheu: ${onlineRoom.hintsEnabled ? 'activadas' : 'desactivadas'}.`
                    : `Configuração bloqueada: ${onlineRoom.hintsEnabled ? 'activadas' : 'desactivadas'}.`}
                />
                {onlineRoom.hostId === myOnlineMemberId && (
                  <JoinRequests
                    requests={pendingJoinRequests}
                    teamCount={onlineRoom.teamCount}
                    onTeamChange={updateJoinRequestTeam}
                    onDecision={decideOnlineJoin}
                  />
                )}
                <div className="teams-grid">
                  {Array.from({ length: onlineRoom.teamCount }, (_, index) => {
                    const teamId = index + 1
                    const teamMembers = onlineRoom.members.filter((member) => member.teamId === teamId)
                    const teamColor = teamColors[(teamId - 1) % teamColors.length]
                    return (
                      <article className={`team-card team-${teamColor}`} key={teamId}>
                        <div className="team-select team-select-static">
                          <span className={`team-token team-token-${teamColor}`}>{teamId}</span>
                          <span><strong>Equipa {teamId}</strong><small>{teamMembers.length} / 6 jogadores</small></span>
                          {teamMembers.length < 2 && <span className="needs-players">Faltam jogadores</span>}
                        </div>
                        <ul className="member-list">
                          {teamMembers.map((member) => (
                            <li className="member online-room-member" key={member.id}>
                              <div className="online-member-info">
                                <PlayerAvatar avatar={member.avatar} name={member.name} className="member-avatar" />
                                <div className="online-member-text">
                                  <span className="member-name">{member.name}{member.id === myOnlineMemberId ? <small>Tu</small> : null}</span>
                                  <div className="online-member-status">
                                    {member.isHost ? <span className="host-chip">ANFITRIÃO</span> : <span className="guest-chip">CONVIDADO</span>}
                                    <span className={`connection-dot ${member.isOnline ? 'connection-online' : ''}`} aria-label={member.isOnline ? 'Ligado' : 'Desligado'} />
                                  </div>
                                </div>
                              </div>
                              <div className="online-member-actions">
                                {onlineRoom.status === 'open' && (onlineRoom.hostId === myOnlineMemberId || member.id === myOnlineMemberId) && (
                                  <select aria-label={`Mover ${member.name} para outra equipa`} value={member.teamId} onChange={(event) => changeOnlineTeam(member.id, Number(event.target.value))}>
                                    {Array.from({ length: onlineRoom.teamCount }, (_, teamIndex) => <option key={teamIndex + 1} value={teamIndex + 1}>Equipa {teamIndex + 1}</option>)}
                                  </select>
                                )}
                                {onlineRoom.hostId === myOnlineMemberId && member.id !== myOnlineMemberId && <button className="remove-player-button" type="button" onClick={() => kickOnlinePlayer(member.id)} aria-label={`Retirar ${member.name} da sala`} title={`Retirar ${member.name}`}><X size={16} aria-hidden="true" /></button>}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </article>
                    )
                  })}
                </div>
                {notice && <p className="notice" role="status">{notice}</p>}
                <div className="setup-footer">
                  <span className="section-footnote"><span className="status-dot" /> Cada equipa precisa de pelo menos 2 jogadores.</span>
                  {onlineRoom.hostId === myOnlineMemberId ? (
                    <button className="button button-primary" type="button" disabled={!canStartOnline || preparingOnlineGame} onClick={startOnlineGame}>Iniciar partida <ArrowRight size={17} aria-hidden="true" /></button>
                  ) : <span className="waiting-host">À espera que o anfitrião inicie a partida…</span>}
                </div>
                {onlineRoom.hostId === myOnlineMemberId && !canStartOnline && <p className="field-caption">Convida participantes até cada equipa ter pelo menos 2 pessoas.</p>}
              </div>
              <aside className="chat-panel">
                <div className="chat-heading"><span>CHAT DA SALA</span><span className="chat-live"><i /> AO VIVO</span></div>
                <div className="chat-messages" aria-live="polite">
                  {chatMessages.length === 0 && <p className="chat-empty">Diz olá à malta! As mensagens ficam apenas nesta sala.</p>}
                  {chatMessages.map((message) => <div className={`chat-message ${message.senderId === myOnlineMemberId ? 'chat-message-own' : ''}`} key={message.id}><strong><PlayerAvatar avatar={message.senderAvatar} name={message.senderName} className="chat-avatar" />{message.senderName}</strong><span>{message.text}</span><small>{new Date(message.sentAt).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}</small></div>)}
                </div>
                <form className="chat-form" onSubmit={sendChatMessage}>
                  <input aria-label="Mensagem de chat" maxLength={300} value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} placeholder={onlineRoom.mediaSettings.textChatEnabled ? 'Escreve uma mensagem…' : 'Chat desativado pelo anfitrião'} disabled={!onlineRoom.mediaSettings.textChatEnabled} />
                  <button type="submit" disabled={!chatDraft.trim() || !onlineRoom.mediaSettings.textChatEnabled} aria-label="Enviar mensagem"><ArrowRight size={17} aria-hidden="true" /></button>
                </form>
              </aside>
            </div>
            <div className="room-actions-footer"><span>Nomes e mensagens são temporários; os resultados guardados são agregados.</span><button className="button button-secondary" type="button" onClick={() => leaveOnlineRoom()}>Sair da sala</button></div>
          </section>
        )}

        {screen === 'online-match' && onlineRoom && !onlineMatch && (matchLoadTimedOut || !realtime?.connected) && (
          <section className="content-section narrow-section">
            <p className="notice" role="status">Ainda não foi possível receber a partida. Verifica a ligação ou volta à sala.</p>
            <button className="button button-secondary" type="button" onClick={() => leaveOnlineRoom()}>Sair da sala</button>
          </section>
        )}

        {screen === 'online-match' && onlineRoom && onlineMatch && (
          <section className="content-section match-section online-section">
            {onlineMatch.status === 'playing' ? (
              <>
                <div className="match-header">
                  <div><span className="eyebrow">PARTIDA ONLINE · {onlineMatch.chaos ? `CAOS ${onlineMatch.chaos.intensity.toLocaleUpperCase('pt-PT')}` : 'ESTADO SINCRONIZADO'}</span><h1>É hora de <span>jogar!</span></h1></div>
                  <RoundClock secondsLeft={onlineMatch.secondsLeft} active={onlineMatch.turnStatus === 'active'} expiredAt={onlineExpiredAt} duration={onlineMatch.chaos?.clockLimit ?? 30} frozen={(onlineMatch.chaos?.frozenSeconds ?? 0) > 0} online />
                </div>
                {onlineRoom.hostId === myOnlineMemberId && onlineRoom.status === 'playing' && (
                  <>
                    <JoinRequests
                      requests={pendingJoinRequests}
                      teamCount={onlineRoom.teamCount}
                      onTeamChange={updateJoinRequestTeam}
                      onDecision={decideOnlineJoin}
                    />
                    <section className="online-player-management" aria-label="Jogadores da sala">
                      <strong>Jogadores na sala</strong>
                      <ul className="online-player-list">
                        {onlineRoom.members.map((member) => (
                          <li key={member.id}>
                            <PlayerAvatar avatar={member.avatar} name={member.name} className="member-avatar" />
                            <span>{member.name}<small>Equipa {member.teamId}</small></span>
                            {member.id !== myOnlineMemberId && <button className="remove-player-button" type="button" onClick={() => kickOnlinePlayer(member.id)} aria-label={`Retirar ${member.name} da partida`} title={`Retirar ${member.name}`}><X size={16} aria-hidden="true" /></button>}
                          </li>
                        ))}
                      </ul>
                    </section>
                  </>
                )}
                {onlineWinnerInProgress && onlineWinner && (
                  <div className="winner-banner winner-banner-inline" role="status">
                    <Trophy className="winner-trophy" size={32} aria-hidden="true" />
                    <div><span className="eyebrow">LÍDER ONLINE</span><h1>{onlineWinner.name} <span>está à frente</span></h1></div>
                  </div>
                )}
                <div className="turn-banner">
                  <span className={`team-token team-token-${onlineMatch.teams.find((team) => team.id === onlineMatch.currentTeamId)?.color ?? 'orange'}`}>{onlineMatch.currentTeamId}</span>
                  <div><small>VEZ DA</small><strong>{onlineMatch.currentTeamName}</strong></div>
                  <span className="turn-role">{onlineMatch.chaos?.duel ? 'DUELO SIMULTÂNEO' : onlineMatch.turnStatus === 'waiting' ? `Aguarda START${onlineStarterName ? ` de ${onlineStarterName}` : ''}` : onlinePrivateTurn?.teamId === onlineMatch.currentTeamId ? onlinePrivateTurn.role === 'human-guesses' ? onlineRoom.hintsEnabled ? 'Adivinha com pistas opcionais' : 'Adivinha sem pistas' : onlinePrivateTurn.role === 'human-gives' ? 'Dá pistas à equipa' : 'Acompanha a ronda' : 'A outra equipa está a jogar'}</span>
                  <span className="turn-card-count">CARTA {Math.min(5, (onlinePrivateTurn?.itemIndex ?? 0) + 1)} / 5</span>
                </div>
                {onlineMatch.chaos?.lastEvent && <ChaosEventNotice key={onlineMatch.chaos.lastEvent.id} teamId={onlineMatch.chaos.lastEvent.teamId} label={onlineMatch.chaos.lastEvent.label} />}
                {onlineMatch.chaos?.duel && <p className="chaos-active-challenge" role="status">DUELO SIMULTÂNEO · {onlineMatch.teams.find((team) => team.id === onlineMatch.chaos?.duel?.teamIds[0])?.name} {onlineMatch.chaos.duel.scores[onlineMatch.chaos.duel.teamIds[0]]} — {onlineMatch.chaos.duel.scores[onlineMatch.chaos.duel.teamIds[1]]} {onlineMatch.teams.find((team) => team.id === onlineMatch.chaos?.duel?.teamIds[1])?.name}</p>}
                <div className={`match-layout ${onlineMatch.chaos ? 'chaos-match-layout' : ''}`}>
                  <div className="preview-card active-game-card">
                    <div className="preview-card-top"><span>{onlinePrivateTurn?.category.toLocaleUpperCase('pt-PT') ?? 'RONDA'}</span><span>{Math.min(5, (onlinePrivateTurn?.itemIndex ?? 0) + 1)} / 5</span></div>
                    {onlineMatch.chaos?.phase === 'memory' && <p>Fase de memorização: {onlineMatch.chaos.memorySeconds} segundos.</p>}
                    {onlineMatch.turnStatus === 'waiting' && onlinePrivateTurn?.items ? (
                      <><div className={`giver-word-list ${onlineMatch.chaos?.phase === 'memory' ? 'chaos-memory-list' : ''}`}>{onlinePrivateTurn.items.map((item, index) => <div className="giver-word" key={`${onlinePrivateTurn.category}-${index}`}><span>{String(index + 1).padStart(2, '0')}</span><strong>{item.word}</strong></div>)}</div><p>Cartas visíveis para acompanhar a jogada. Aguarda o início do cronómetro.</p></>
                    ) : onlineMatch.turnStatus === 'waiting' ? (
                      <div className="online-waiting-card">A jogada está preparada.<br /><span>{onlineStarterName ? `${onlineStarterName} inicia quando estiver pronto.` : 'Aguarda o jogador responsável pelo START.'}</span></div>
                    ) : (onlinePrivateTurn?.teamId !== onlineMatch.currentTeamId && !onlineDuelParticipant) || !onlinePrivateTurn ? (
                      onlinePrivateTurn?.items ? (
                        <><div className="giver-word-list">{onlinePrivateTurn.items.map((item, index) => {
                        const result = onlinePrivateTurn.results?.[index] ?? 'pending'
                        return <div className={`giver-word ${index === onlinePrivateTurn.itemIndex ? 'giver-word-current' : ''} ${result === 'correct' || result === 'skipped' ? 'giver-word-done' : ''}`} key={`${onlinePrivateTurn.category}-${index}`}><span>{result === 'correct' ? <Check size={15} aria-label="Acertou" /> : result === 'skipped' ? <ArrowRight size={15} aria-label="Passou" /> : String(index + 1).padStart(2, '0')}</span><strong>{item.word}</strong></div>
                        })}</div><p>Acompanha a carta da equipa em jogo.</p></>
                      ) : <div className="online-waiting-card">A equipa está a jogar.<br /><span>Prepara-te para a próxima ronda.</span></div>
                    ) : onlinePrivateTurn.role === 'human-guesses' ? (
                      <>
                        {onlineRoom.hintsEnabled && !onlinePrivateTurn.item?.hint ? (
                          <div className="online-waiting-card">Esta palavra não tem pista escrita. Aguarda a pista do colega.</div>
                        ) : onlineRoom.hintsEnabled ? shownHintKey === onlineHintKey ? (
                        <div className="preview-card-word hint-word">{onlinePrivateTurn.item?.hint}</div>
                        ) : (
                          <button className="button button-secondary reveal-hint-button" type="button" onClick={() => setShownHintKey(onlineHintKey)}>
                            Ver pista <Lightbulb size={17} aria-hidden="true" />
                          </button>
                        ) : (
                          <div className="online-waiting-card">Pistas desactivadas nesta partida.</div>
                        )}
                        <p>{onlineRoom.hintsEnabled ? 'O colega dá a pista. Confirma o acerto ou passa.' : 'Adivinha o item sem pistas. Confirma o acerto ou passa.'}</p>
                      </>
                    ) : onlinePrivateTurn.role === 'human-gives' ? (
                      <><div className="giver-word-list">{(onlinePrivateTurn.items ?? (onlineMatch.chaos?.challenge === 'memory' ? Array.from({ length: 5 }, () => ({ word: '' })) : [])).map((item, index) => {
                        const result = onlinePrivateTurn.results?.[index] ?? 'pending'
                        return <button className={`giver-word ${index === onlineSelectedItemIndex ? 'giver-word-current' : ''} ${result === 'correct' || result === 'skipped' ? 'giver-word-done' : ''}`} type="button" disabled={selectingOnlineItem || result !== 'pending'} aria-pressed={index === onlineSelectedItemIndex} onClick={() => selectOnlineCardItem(index)} key={`${onlinePrivateTurn.category}-${index}`}><span>{result === 'correct' ? <Check size={15} aria-label="Acertou" /> : result === 'skipped' ? <ArrowRight size={15} aria-label="Passou" /> : String(index + 1).padStart(2, '0')}</span><strong>{onlineMatch.chaos?.challenge === 'memory' ? `Conteúdo ${index + 1}` : item.word}</strong></button>
                      })}</div><p>Esta carta só é visível para ti. Dá pistas e confirma cada acerto.</p></>
                    ) : onlinePrivateTurn.role === 'watching' ? (
                      <div className="online-waiting-card">O colega está a dar pistas.<br /><span>A equipa adversária vê os conteúdos para fiscalizar.</span></div>
                    ) : <div className="online-waiting-card">Acompanha a ronda e prepara-te para a próxima jogada.</div>}
                    {onlineMatch.turnStatus === 'active' && onlineMatch.chaos?.challenge && <p className="chaos-active-challenge"><strong>{chaosChallenges.find((entry) => entry.id === onlineMatch.chaos?.challenge)?.name}:</strong> {chaosChallenges.find((entry) => entry.id === onlineMatch.chaos?.challenge)?.description}</p>}
                    {onlineMatch.turnStatus === 'active' && onlinePrivateTurn?.role === 'human-gives' && onlinePrivateTurn.forbiddenWords && <p className="chaos-forbidden"><strong>Não podes dizer:</strong> {onlinePrivateTurn.forbiddenWords.join(' · ')}</p>}
                    {onlineMatch.turnStatus === 'active' && onlinePrivateTurn?.role === 'human-gives' && onlineMatch.chaos?.hintItemIndex === onlinePrivateTurn.itemIndex && onlinePrivateTurn.item?.hint && <p className="chaos-extra-hint"><strong>Pista extra:</strong> {onlinePrivateTurn.item.hint}</p>}
                    {onlineMatch.turnStatus === 'waiting' && onlineMatch.chaos && onlineMatch.chaos.phase !== 'memory' && <ChaosWheel challenge={onlineMatch.chaos.challenge} phase={onlineMatch.chaos.phase} choices={onlineMatch.chaos.availableChallenges} revealAt={onlineMatch.chaos.revealAt} required={(onlineMatch.chaos.pendingWheels[onlineMatch.currentTeamId] ?? 0) > 0} canControl={onlineMatch.starterId === myOnlineMemberId} busy={turnStarting || spinningChaos} onSpin={() => spinOnlineChaos()} onStart={startOnlineTurn} onTest={chaosDevEnabled ? spinOnlineChaos : undefined} />}
                    {onlineMatch.turnStatus === 'waiting' && !onlineMatch.chaos && onlineMatch.starterId === myOnlineMemberId && (
                      <div className="game-actions">
                        <button className="button button-primary button-start-turn" type="button" disabled={turnStarting} onClick={startOnlineTurn}>
                          {turnStarting ? <><LoaderCircle size={16} className="spin" aria-hidden="true" /> A INICIAR…</> : <>START — INICIAR JOGADA <ArrowRight size={17} aria-hidden="true" /></>}
                        </button>
                      </div>
                    )}
                    {onlineMatch.turnStatus === 'active' && onlinePrivateTurn?.role === 'human-gives' && (onlinePrivateTurn.teamId === onlineMatch.currentTeamId || onlineDuelParticipant) && (
                      <div className="game-actions">
                        <button className="button button-secondary skip-button" type="button" disabled={selectingOnlineItem} onClick={() => resolveOnlineItem(false, onlineSelectedItemIndex)}>Passar <ArrowRight size={17} aria-hidden="true" /></button>
                        <button className="button button-primary correct-action" type="button" disabled={selectingOnlineItem} onClick={() => resolveOnlineItem(true, onlineSelectedItemIndex)}>{onlinePrivateTurn.role === 'human-gives' ? 'A equipa acertou' : 'Acertámos!'} <Check size={17} aria-hidden="true" /></button>
                      </div>
                    )}
                    {notice && <p className="online-error" role="status">{notice}</p>}
                  </div>
                  <div className="board-panel live-board-panel">
                    <div className="board-panel-heading"><div><span className="eyebrow">TABULEIRO · META NA CASA {onlineMatch.boardLength}</span><strong>Corrida até à meta</strong></div><Flag className="finish-flag" size={20} aria-hidden="true" /></div>
                    <BoardTrack teams={onlineMatch.teams} boardLength={onlineMatch.boardLength} activeTeamId={onlineMatch.currentTeamId} chaosIntensity={onlineMatch.chaos?.intensity} enabledChallenges={onlineMatch.chaos?.availableChallenges} />
                    {onlineMatch.chaos && <ChaosPowers inventory={onlineMatch.chaos.inventory[onlineMatch.currentTeamId] ?? []} canUse={onlineMatch.turnStatus === 'active' && !onlineMatch.chaos.duel && !onlineMatch.chaos.powerUsed && onlinePrivateTurn?.role === 'human-gives' && onlinePrivateTurn.teamId === onlineMatch.currentTeamId} canReplace={onlineMatch.turnStatus === 'waiting' && onlineMatch.chaos.phase === 'ready' && !onlineMatch.chaos.powerUsed && onlineMatch.starterId === myOnlineMemberId} canLifeline={Boolean(onlinePrivateTurn?.canUseLifeline)} onUse={useOnlineChaosPower} onTestGrant={chaosDevEnabled && onlineRoom.hostId === myOnlineMemberId ? testOnlineChaosPower : undefined} />}
                    {onlineMatch.chaos && <ChaosAchievements achievements={onlineMatch.chaos.achievements[onlineMatch.currentTeamId] ?? []} history={localChaosAchievementHistory} />}
                    <div className="team-score-list">{onlineMatch.teams.map((team) => <div className={`score-row score-${team.color} ${team.id === onlineMatch.currentTeamId ? 'score-active' : ''}`} key={team.id}><span className="score-dot" /><span className="score-team-info"><span>{team.name}</span><span className="score-members">{team.members.map((member) => <PlayerAvatar key={member.id} avatar={member.avatar} name={member.name} className="score-member-avatar" />)}</span></span><strong>{team.position} / {onlineMatch.boardLength}{(onlineMatch.chaos?.shields[team.id] ?? 0) > 0 ? ` · Escudos ${onlineMatch.chaos!.shields[team.id]}` : ''}</strong></div>)}</div>
                  </div>
                </div>
                <div className="online-match-chat">
                  <div className="chat-heading"><span>CHAT DA PARTIDA</span><span className="chat-live"><i /> AO VIVO</span></div>
                  <div className="chat-messages" aria-live="polite">{chatMessages.map((message) => <div className={`chat-message ${message.senderId === myOnlineMemberId ? 'chat-message-own' : ''}`} key={message.id}><strong><PlayerAvatar avatar={message.senderAvatar} name={message.senderName} className="chat-avatar" />{message.senderName}</strong><span>{message.text}</span></div>)}</div>
                  <form className="chat-form" onSubmit={sendChatMessage}><input aria-label="Mensagem de chat" maxLength={300} value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} placeholder={onlineRoom.mediaSettings.textChatEnabled ? 'Escreve uma mensagem…' : 'Chat desativado pelo anfitrião'} disabled={!onlineRoom.mediaSettings.textChatEnabled} /><button type="submit" disabled={!chatDraft.trim() || !onlineRoom.mediaSettings.textChatEnabled} aria-label="Enviar mensagem"><ArrowRight size={17} aria-hidden="true" /></button></form>
                </div>
              </>
            ) : (
              <>
                <RoundClock secondsLeft={0} active={false} expiredAt={onlineExpiredAt} online hideWhenIdle />
                <div className="winner-banner" role="status">
                  {onlineMatch.endReason === 'cards-exhausted' ? <CircleHelp className="winner-trophy" size={32} aria-hidden="true" /> : <Trophy className="winner-trophy" size={32} aria-hidden="true" />}
                  <div>
                    <span className="eyebrow">FIM DA PARTIDA ONLINE</span>
                    <h1>{onlineMatch.endReason === 'cards-exhausted' ? 'Baralho desta partida terminou' : `${onlineWinner?.name ?? 'Partida terminada'} venceu!`}</h1>
                    {onlineMatch.endReason === 'cards-exhausted' && <p>As cartas desta partida foram usadas. O anfitrião pode iniciar outra partida com um baralho novo.</p>}
                  </div>
                  {onlineRoom.hostId === myOnlineMemberId ? (
                    <button className="button button-primary" type="button" onClick={startOnlineGame}>Nova partida <ArrowRight size={17} aria-hidden="true" /></button>
                  ) : (
                    <button className="button button-primary" type="button" onClick={() => leaveOnlineRoom()}>Voltar ao menu <ArrowRight size={17} aria-hidden="true" /></button>
                  )}
                </div>
                <div className="board-panel live-board-panel">
                  <div className="board-panel-heading"><div><span className="eyebrow">TABULEIRO FINAL · META NA CASA {onlineMatch.boardLength}</span><strong>Corrida até à meta</strong></div><Flag className="finish-flag" size={20} aria-hidden="true" /></div>
                  <BoardTrack teams={onlineMatch.teams} boardLength={onlineMatch.boardLength} activeTeamId={onlineMatch.winnerTeamId ?? 0} />
                </div>
                <div className="final-scores">{[...onlineMatch.teams].sort((left, right) => right.position - left.position).map((team, index) => <div className={`final-score score-${team.color}`} key={team.id}><span>{index + 1}.</span><strong>{team.name}</strong><span>{team.position} casas</span></div>)}</div>
              </>
            )}
            <div className="room-actions-footer"><span>Podes sair da sala a qualquer momento; a equipa continua sem ti.</span><button className="button button-secondary" type="button" onClick={() => leaveOnlineRoom()}><LogOut size={16} aria-hidden="true" /> Sair da sala</button></div>
          </section>
        )}

        {screen === 'help' && (
          <section className="content-section narrow-section">
            <div className="section-heading"><span className="eyebrow">REGRAS RÁPIDAS</span><h1>Como se <span>joga?</span></h1><p>Explica, adivinha e avança em equipa.</p></div>
            <div className="info-panel">
              <div className="rule-row"><span>01</span><p>Uma pessoa vê uma carta com cinco itens e dá pistas para a sua equipa os adivinhar.</p></div>
              <div className="rule-row"><span>02</span><p>A equipa tem 30 segundos. Falar, escrever e fazer mímica são permitidos.</p></div>
              <div className="rule-row"><span>03</span><p>Quem vê a carta escolhe qualquer item, confirma cada acerto e avança uma casa. Passar não avança.</p></div>
              <div className="rule-row"><span>04</span><p>Ganha a primeira equipa a alcançar ou ultrapassar a casa final.</p></div>
              <p className="demo-disclaimer">Reúne pessoas para jogar localmente ou convida amigos para uma sala online usando o código.</p>
            </div>
          </section>
        )}

        {screen === 'credits' && (
          <section className="content-section narrow-section">
            <div className="section-heading"><span className="eyebrow">MAXAKA · VERSÃO INICIAL</span><h1>Jogo bom é <span>jogo junto.</span></h1><p>Um projeto de convívio, palavras e referências de Moçambique.</p></div>
            <div className="info-panel credits-panel">
              <Sparkles className="credits-symbol" size={30} aria-hidden="true" />
              <dl className="credits-list">
                <div><dt>Fundador e criador</dt><dd>Ambrósio Rafael de Jesus Chichava</dd></div>
                <div><dt>Desenvolvimento do produto</dt><dd>MAXAKA</dd></div>
              </dl>
              <p className="credits-copyright">© 2026 — MAXAKA</p>
            </div>
          </section>
        )}

        {screen === 'helpdesk' && (
          <section className="content-section helpdesk-section">
            <div className="section-heading">
              <span className="eyebrow">MAXAKA · ESTAMOS AQUI PARA AJUDAR</span>
              <h1>Suporte</h1>
              <p>Entra em contacto diretamente ou consulta as respostas às dúvidas mais comuns.</p>
            </div>

            <div className="support-contact-grid">
              <article className="info-panel support-contact-card">
                <span className="support-contact-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none"><path d="M20 11.5a8 8 0 0 1-11.8 7L4 20l1.5-4.1A8 8 0 1 1 20 11.5Z" /><path d="M9 8.5c.4 2.3 1.7 3.6 4 4" /></svg>
                </span>
                <h2>WhatsApp</h2>
                <p>Envia uma mensagem ao suporte MAXAKA.</p>
                <strong className="support-contact-number">{supportPhoneNumber}</strong>
                <a className="button button-primary" href={supportWhatsAppUrl} target="_blank" rel="noreferrer">
                  Contactar pelo WhatsApp <ArrowUpRight size={17} aria-hidden="true" />
                </a>
              </article>
              <article className="info-panel support-contact-card">
                <span className="support-contact-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none"><path d="M7 3H4.8A1.8 1.8 0 0 0 3 4.8C3 13.7 10.3 21 19.2 21a1.8 1.8 0 0 0 1.8-1.8V17l-5-2-1.5 2a14 14 0 0 1-6.5-6.5L10 9 8 4 7 3Z" /></svg>
                </span>
                <h2>Chamada telefónica</h2>
                <p>Se preferires, liga diretamente para o suporte.</p>
                <strong className="support-contact-number">{supportPhoneNumber}</strong>
                <div className="support-contact-actions">
                  <a className="button button-primary" href="tel:+258845309072">Ligar para o suporte <ArrowUpRight size={17} aria-hidden="true" /></a>
                  <button className="button button-secondary" type="button" onClick={() => void copySupportPhoneNumber()}>Copiar número</button>
                </div>
                <p className="support-contact-notice" role="status" aria-live="polite">{supportPhoneNotice}</p>
              </article>
            </div>

            <div className="support-center-grid">
              <section className="info-panel support-request-panel">
                <h2>Contactar o suporte</h2>
                <p>Preenche os dados para preparar uma mensagem no WhatsApp. Revê e envia-a na aplicação.</p>
                <form className="support-request-form" onSubmit={prepareSupportMessage}>
                  <label htmlFor="support-subject">Assunto do pedido</label>
                  <input id="support-subject" name="subject" maxLength={100} required value={supportSubject} onChange={(event) => { setSupportSubject(event.target.value); setPreparedSupportUrl(''); setSupportCenterNotice('') }} placeholder="Resume o problema" />
                  <label htmlFor="support-category">Categoria do problema</label>
                  <select id="support-category" name="category" value={supportCategory} onChange={(event) => { const category = supportCategories.find((candidate) => candidate === event.target.value); if (category) setSupportCategory(category); setPreparedSupportUrl(''); setSupportCenterNotice('') }}>
                    {supportCategories.map((category) => <option key={category} value={category}>{category}</option>)}
                  </select>
                  <label htmlFor="support-description">Descrição detalhada</label>
                  <textarea id="support-description" name="description" maxLength={3000} required value={supportDescription} onChange={(event) => { setSupportDescription(event.target.value); setPreparedSupportUrl(''); setSupportCenterNotice('') }} placeholder="Conta-nos o que aconteceu e os passos para reproduzir o problema." rows={5} />
                  <label htmlFor="support-screenshot">Captura de ecrã (opcional)</label>
                  <input id="support-screenshot" name="screenshot" type="file" accept="image/png,image/jpeg,image/webp" onChange={selectSupportScreenshot} />
                  <span className="support-form-hint">
                    {supportScreenshotName ? `Imagem selecionada: ${supportScreenshotName}. Anexa-a manualmente no WhatsApp depois de abrir a conversa.` : 'PNG, JPEG ou WebP, até 5 MB. A imagem não é enviada por esta página; podes anexá-la no WhatsApp.'}
                  </span>
                  <button className="button button-primary" type="submit">Preparar mensagem para WhatsApp <ArrowUpRight size={17} aria-hidden="true" /></button>
                </form>
                {supportCenterNotice && <p className="support-form-notice" role="status" aria-live="polite">{supportCenterNotice}</p>}
                {preparedSupportUrl && <a className="support-prepared-link" href={preparedSupportUrl} target="_blank" rel="noreferrer">Abrir WhatsApp com mensagem preparada <ArrowUpRight size={17} aria-hidden="true" /></a>}
              </section>

              <section className="info-panel support-faq-panel">
                <h2>Perguntas frequentes</h2>
                <div className="support-faq-list">
                  {supportFAQs.map((faq) => (
                    <details className="support-faq-item" key={faq.question}>
                      <summary>{faq.question}</summary>
                      <p>{faq.answer}</p>
                    </details>
                  ))}
                </div>
              </section>
            </div>
          </section>
        )}

        {screen === 'support' && (
          <section className="content-section support-section">
            <div className="section-heading">
              <span className="eyebrow">MAXAKA · APOIO VOLUNTÁRIO</span>
              <h1>Apoiar o <span>MAXAKA</span></h1>
              <p>O teu contributo ajuda a desenvolver o jogo, manter os servidores e criar novas funcionalidades. Apoiar é totalmente voluntário.</p>
            </div>
            <div className="support-methods">
              {supportMethods.map((method) => (
                <article className="info-panel support-card" key={method.id}>
                  <div className="support-method-brand">
                    <img className="support-method-logo" src={method.logo} alt="" />
                    <span className="eyebrow">{method.name}</span>
                  </div>
                  <span className="support-detail">{method.detail}</span>
                  <strong className="support-number">{method.number}</strong>
                  <p className="support-holder">Titular: <strong>{method.holder}</strong></p>
                  <button className="button button-secondary support-copy" type="button" onClick={() => void copySupportNumber(method.id, method.number)}>
                    {copiedSupportMethod === method.id ? 'Copiado' : 'Copiar número'}
                  </button>
                </article>
              ))}
            </div>
            <p className="support-notice" role="status" aria-live="polite">{supportNotice}</p>
            <div className="info-panel support-instructions">
              <h2>Como apoiar</h2>
              <ol>
                <li>Escolhe um dos métodos e copia o respetivo número.</li>
                <li>Abre a aplicação eMola, M-Pesa ou Millennium BIM e inicia uma transferência ou envio de dinheiro.</li>
                <li>Introduz o número ou conta, confirma o nome do titular apresentado pela aplicação e escolhe o valor que queres enviar.</li>
                <li>Confirma a operação diretamente na aplicação do teu banco ou serviço de pagamentos.</li>
              </ol>
            </div>
            <p className="support-thanks">Obrigado por ajudares o MAXAKA a crescer. Cada apoio faz diferença. <Heart size={14} fill="currentColor" aria-hidden="true" /></p>
          </section>
        )}
      </div>

      {screen === 'home' && (
        <footer className="site-footer">
          <SocialLinks />
          <div className="home-footer-inner">
            <button className="home-footer-brand" type="button" onClick={goHome}><span className="brand-mark" aria-hidden="true">M</span> MAXAKA</button>
            <span className="home-footer-copy">© 2026 MAXAKA · JOGA À TUA MANEIRA</span>
            <nav aria-label="Navegação de rodapé">
              <button type="button" onClick={() => setScreen('help')}>Ajuda</button>
              <button type="button" onClick={() => { setPreparedSupportUrl(''); setSupportCenterNotice(''); setSupportPhoneNotice(''); setScreen('helpdesk') }}>Suporte</button>
              <button type="button" onClick={() => setScreen('credits')}>Créditos</button>
              <button type="button" onClick={() => { setSupportNotice(''); setCopiedSupportMethod(null); setScreen('support') }}>Apoiar</button>
            </nav>
          </div>
        </footer>
      )}
    </main>
  )
}

export default App
