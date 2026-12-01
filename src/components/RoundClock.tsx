import { useEffect, useState } from 'react'

type RoundClockProps = {
  secondsLeft: number
  active: boolean
  expiredAt: number
  online?: boolean
  hideWhenIdle?: boolean
  duration?: number
  frozen?: boolean
}

const TOTAL_SECONDS = 30
const BURST_MS = 550
const NOTICE_MS = 1900

export default function RoundClock({ secondsLeft, active, expiredAt, online = false, hideWhenIdle = false, duration = TOTAL_SECONDS, frozen = false }: RoundClockProps) {
  const [phase, setPhase] = useState<'burst' | 'ended' | null>(null)

  useEffect(() => {
    const age = Date.now() - expiredAt
    if (!expiredAt || age >= NOTICE_MS) return
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const first = window.setTimeout(() => setPhase(!reducedMotion && age < BURST_MS ? 'burst' : 'ended'), 0)
    const second = window.setTimeout(() => setPhase('ended'), Math.max(0, BURST_MS - age))
    const last = window.setTimeout(() => setPhase(null), NOTICE_MS - age)
    return () => {
      window.clearTimeout(first)
      window.clearTimeout(second)
      window.clearTimeout(last)
    }
  }, [expiredAt])

  const expired = phase !== null && !active
  const remaining = expired ? 0 : Math.max(0, Math.min(duration, secondsLeft))
  const urgent = active && remaining > 0 && remaining <= 5

  if (hideWhenIdle && phase === null) return null

  return (
    <div className={`timer-preview game-clock ${urgent ? 'game-clock-urgent' : ''} ${frozen ? 'game-clock-frozen' : ''} ${expired ? `game-clock-${phase}` : ''}`}>
      <div className="game-clock-face" role="timer" aria-label={`Tempo restante: ${remaining} segundos`}>
        <svg className="game-clock-ring" viewBox="0 0 100 100" aria-hidden="true">
          <circle className="game-clock-ring-track" cx="50" cy="50" r="44" />
          <circle className="game-clock-ring-progress" cx="50" cy="50" r="44" pathLength="100" strokeDasharray={`${remaining / duration * 100} 100`} />
        </svg>
        <strong>00:{String(remaining).padStart(2, '0')}</strong>
        {phase === 'burst' && !active && <span className="game-clock-burst" aria-hidden="true">{Array.from({ length: 8 }, (_, index) => <i key={index} />)}</span>}
      </div>
      <div className="game-clock-copy">
        <small>TEMPO DA RONDA</small>
        {phase === 'ended' && !active ? <span role="status">Tempo esgotado!</span> : <span>{frozen ? 'Cronómetro congelado' : active ? online ? 'Cronómetro sincronizado' : 'Cronómetro ativo' : 'À espera do START'}</span>}
      </div>
    </div>
  )
}
