import { useEffect, useMemo, useRef, useState } from 'react'
import { gameCategories } from '../game/categories.ts'
import { createTrackPositions } from './boardTrackLayout.ts'
import { CircleDot, Clock3, EyeOff, Gift, Hand, Shield, Star, Swords, Zap } from 'lucide-react'
import { chaosBoardTiles, type ChaosChallengeId, type ChaosIntensity } from '../game/chaos.ts'

export type BoardTeam = {
  id: number
  name: string
  color: string
  position: number
  members: Array<{
    id: string
    name: string
    avatar: string
  }>
}

type BoardTrackProps = {
  teams: BoardTeam[]
  boardLength: number
  activeTeamId: number
  chaosIntensity?: ChaosIntensity
  enabledChallenges?: readonly ChaosChallengeId[]
}

const categoryColors = ['orange', 'gold', 'orange-dark', 'ink'] as const
const categoryShortLabels: Partial<Record<(typeof gameCategories)[number], string>> = {
  'Cultura moçambicana': 'Cult.',
  Geografia: 'Geo.',
  'História e personalidades': 'Hist.',
  'Gastronomia e natureza': 'Gastro',
  'Ciência, artes e desporto': 'Ciênc.',
  Profissões: 'Prof.',
  Tecnologia: 'Tec.',
  Desporto: 'Desp.',
  Animais: 'Anim.',
  Natureza: 'Natur.',
  Viagens: 'Viag.',
  'Casa e objetos': 'Obj.',
  'Cidade e transporte': 'Cidade',
  'Ciência e corpo': 'Corpo',
  'Comida e bebida': 'Bebida',
  'Desporto e jogos': 'Jogos',
  'Escola e aprendizagem': 'Escola',
  'Família e convivência': 'Fam.',
  'História e sociedade': 'Hist.',
  'Lazer e cotidiano': 'Lazer',
  'Moda e cuidados': 'Moda',
  Moçambique: 'Moç.',
  'Música e artes': 'Artes',
  'Viagem e geografia': 'Viagem',
}
const categories = gameCategories.map((name, index) => ({
  name,
  shortLabel: categoryShortLabels[name] ?? name,
  color: categoryColors[index % categoryColors.length],
}))

function boundedPosition(position: number, boardLength: number): number {
  return Math.min(boardLength, Math.max(0, position))
}

export default function BoardTrack({ teams, boardLength, activeTeamId, chaosIntensity, enabledChallenges = [] }: BoardTrackProps) {
  const targetSignature = teams.map((team) => `${team.id}:${team.position}`).join(',')
  const targets = useMemo(
    () => new Map(
      targetSignature.split(',').filter(Boolean).map((entry) => {
        const [teamId, position] = entry.split(':').map(Number)
        return [teamId!, boundedPosition(position!, boardLength)]
      }),
    ),
    [targetSignature, boardLength],
  )
  const [visualPositions, setVisualPositions] = useState(
    () => new Map(teams.map((team) => [team.id, boundedPosition(team.position, boardLength)])),
  )
  const visualPositionsRef = useRef(visualPositions)
  const [selectedCategory, setSelectedCategory] = useState<{ position: number; name: string } | null>(null)
  const positions = useMemo(() => createTrackPositions(boardLength), [boardLength])
  const specialTiles = useMemo(() => chaosIntensity ? chaosBoardTiles(boardLength, chaosIntensity) : new Map(), [boardLength, chaosIntensity])
  const teamsAtPosition = new Map<number, BoardTeam[]>()

  for (const team of teams) {
    const position = boundedPosition(visualPositions.get(team.id) ?? 0, boardLength)
    const positionedTeams = teamsAtPosition.get(position) ?? []
    positionedTeams.push(team)
    teamsAtPosition.set(position, positionedTeams)
  }

  useEffect(() => {
    let timer: number | undefined
    const teamIds = [...targets.keys()]

    const step = () => {
      const current = visualPositionsRef.current
      let hasMovement = false
      const next = new Map<number, number>()

      for (const teamId of teamIds) {
        const position = current.get(teamId) ?? 0
        const target = targets.get(teamId) ?? position
        if (position !== target) hasMovement = true
        next.set(teamId, position === target ? position : position + Math.sign(target - position))
      }

      if (!hasMovement) return
      visualPositionsRef.current = next
      setVisualPositions(next)
      timer = window.setTimeout(step, 150)
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      timer = window.setTimeout(() => {
        const next = new Map(targets)
        visualPositionsRef.current = next
        setVisualPositions(next)
      }, 0)
    } else {
      timer = window.setTimeout(step, 150)
    }

    return () => {
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [targetSignature, targets])

  return (
    <>
      <div
        className="track live-track"
        role="group"
        aria-label={`Tabuleiro quadrado: ${boardLength} avanços, início e chegada`}
      >
        {positions.map((position, index) => {
          const isStart = index === 0
          const isFinish = index === boardLength
          const category = categories[index % categories.length]
          if (!category) return null
          const tile = specialTiles.get(index)
          const specialName = tile === 'gift' ? 'Presente' : tile === 'star' ? 'Bónus' : tile === 'lightning' ? 'Relâmpago' : tile === 'clock' ? 'Tempo' : tile === 'wheel' ? 'Roleta' : tile === 'duel' && enabledChallenges.includes('duel') ? 'Duelo' : tile === 'shield' ? 'Escudo' : tile === 'mime' && enabledChallenges.includes('mime') ? 'Mímica' : tile === 'mystery' && enabledChallenges.includes('mystery') ? 'Mistério' : null
          const visibleLabel = isStart ? 'INÍCIO' : specialName ?? category.shortLabel

          return (
            <button
              className={`track-tile ${position.isCorner ? 'track-corner' : ''} ${isStart ? 'track-start' : ''} ${isFinish ? 'track-finish' : ''} ${teamsAtPosition.has(index) ? 'track-has-pieces' : ''} ${teamsAtPosition.get(index)?.some((team) => team.id === activeTeamId) ? 'track-active-position' : ''}`}
              key={index}
              type="button"
              aria-label={`${isStart ? 'Início' : isFinish ? `Chegada, casa ${index}` : `Casa ${index}`}, ${specialName ?? category.name}`}
              aria-pressed={selectedCategory?.position === index}
              title={specialName ?? category.name}
              onFocus={() => setSelectedCategory({ position: index, name: specialName ?? category.name })}
              onClick={() => setSelectedCategory({ position: index, name: specialName ?? category.name })}
              style={{ left: `${position.x}%`, top: `${position.y}%` }}
            >
              <span className={`track-category-band track-category-${category.color}`} aria-hidden="true" />
              {specialName && <span className="chaos-track-icon" aria-hidden="true">{tile === 'gift' ? <Gift size={12} /> : tile === 'star' ? <Star size={12} /> : tile === 'clock' ? <Clock3 size={12} /> : tile === 'wheel' ? <CircleDot size={12} /> : tile === 'shield' ? <Shield size={12} /> : tile === 'duel' ? <Swords size={12} /> : tile === 'mime' ? <Hand size={12} /> : tile === 'mystery' ? <EyeOff size={12} /> : <Zap size={12} />}</span>}
              <span className="track-category-label" aria-hidden="true">
                {isFinish ? <><span className="track-label-full">CHEGADA</span><span className="track-label-short">META</span></> : visibleLabel}
              </span>
              {!isStart && <span className="track-position-number" aria-hidden="true">{index}</span>}
            </button>
          )
        })}
        <div className="board-center-brand" aria-label="MAXAKA">
          <span className="board-center-logo"><img className="board-brand-logo" src="/favicon.svg" alt="" aria-hidden="true" /></span>
          <strong>MAXAKA</strong>
          <span className="board-center-caption" aria-hidden="true">JUNTOS ATÉ À META</span>
        </div>
        {[...teamsAtPosition.entries()].map(([position, positionedTeams]) => {
          const point = positions[position]
          if (!point) return null

          return (
            <span
              className={`track-pieces track-pieces-${Math.min(positionedTeams.length, 5)} ${point.isCorner ? 'track-pieces-corner' : ''}`}
              key={position}
              aria-label={`${positionedTeams.map((team) => team.name).join(', ')}: casa ${position}`}
              style={{ left: `${point.x}%`, top: `${point.y}%` }}
            >
              {positionedTeams.map((team) => (
                <i
                  className={`track-token track-token-${team.color} ${team.id === activeTeamId ? 'track-token-active' : ''}`}
                  key={team.id}
                  aria-label={`${team.name}, casa ${position}`}
                  title={`${team.name}: ${position === 0 ? 'Início' : position === boardLength ? 'Chegada' : `casa ${position}`}`}
                >
                  {team.id}
                </i>
              ))}
            </span>
          )
        })}
      </div>
      {selectedCategory && (
        <output className="track-category-details" aria-live="polite">
          {selectedCategory.name}
        </output>
      )}
      {chaosIntensity && <p className="chaos-track-legend"><Gift size={14} aria-hidden="true" /> Presente <Star size={14} aria-hidden="true" /> Bónus <Zap size={14} aria-hidden="true" /> Relâmpago <Swords size={14} aria-hidden="true" /> Duelo <Shield size={14} aria-hidden="true" /> Escudo <Clock3 size={14} aria-hidden="true" /> Tempo <CircleDot size={14} aria-hidden="true" /> Roleta {enabledChallenges.includes('mime') && <><Hand size={14} aria-hidden="true" /> Mímica</>}{enabledChallenges.includes('mystery') && <><EyeOff size={14} aria-hidden="true" /> Mistério</>}</p>}
    </>
  )
}
