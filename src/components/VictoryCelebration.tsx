import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowRight, Trophy, Volume2, VolumeX } from 'lucide-react'
import type { RankingEntry } from '../game/ranking.ts'

type Props = {
  ranking: RankingEntry[]
  totalCorrectAnswers: number
  canRestart: boolean
  online: boolean
  restarting?: boolean
  notice?: string
  onRestart: () => void
  onLobby: () => void
  onMenu: () => void
}

function readSoundPreference(): boolean {
  try { return window.localStorage.getItem('maxaka.victory-sound') === 'on' } catch { return false }
}

function playVictorySound(): void {
  try {
    const context = new AudioContext()
    const gain = context.createGain()
    gain.gain.setValueAtTime(0.0001, context.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.055, context.currentTime + 0.03)
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.8)
    gain.connect(context.destination)
    for (const [index, frequency] of [523.25, 659.25, 783.99].entries()) {
      const oscillator = context.createOscillator()
      oscillator.type = 'sine'
      oscillator.frequency.value = frequency
      oscillator.connect(gain)
      oscillator.start(context.currentTime + index * 0.12)
      oscillator.stop(context.currentTime + 0.8)
    }
    window.setTimeout(() => { void context.close() }, 1100)
  } catch { /* A celebração também funciona sem áudio. */ }
}

function AnimatedScore({ value, animate }: { value: number; animate: boolean }) {
  const [display, setDisplay] = useState(animate ? 0 : value)
  useEffect(() => {
    if (!animate) return
    let frame = 0
    let started: number | undefined
    const step = (time: number) => {
      started ??= time
      const progress = Math.min(1, (time - started) / 950)
      setDisplay(Math.round(value * (1 - (1 - progress) ** 3)))
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value, animate])
  return <span aria-label={String(value)}>{animate ? display : value}</span>
}

export default function VictoryCelebration({ ranking, totalCorrectAnswers, canRestart, online, restarting = false, notice = '', onRestart, onLobby, onMenu }: Props) {
  const winner = ranking.find((team) => team.isWinner)
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const [showRanking, setShowRanking] = useState(reducedMotion)
  const [skipped, setSkipped] = useState(false)
  const [soundOn, setSoundOn] = useState(readSoundPreference)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const playedRef = useRef(false)

  useEffect(() => {
    titleRef.current?.focus()
    if (!playedRef.current && readSoundPreference()) playVictorySound()
    playedRef.current = true
    if (reducedMotion) return
    const timer = window.setTimeout(() => setShowRanking(true), 2900)
    return () => window.clearTimeout(timer)
  }, [reducedMotion])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const buttons = [...(panelRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
      if (!buttons.length) return
      const first = buttons[0]!
      const last = buttons[buttons.length - 1]!
      if (event.shiftKey && (document.activeElement === first || document.activeElement === titleRef.current)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [])

  useEffect(() => {
    if (showRanking && document.activeElement === document.body) titleRef.current?.focus()
  }, [showRanking])

  if (!winner) return null
  const top = ranking.filter((team) => team.rank <= 3)
  const bestCorrect = Math.max(...ranking.map((team) => team.correctAnswers))
  const leaders = ranking.filter((team) => team.correctAnswers === bestCorrect)
  const showOtherLeaders = bestCorrect > winner.correctAnswers
  const hasChaosStatistics = ranking.some((team) => team.bonusPoints !== undefined)

  function toggleSound(): void {
    const next = !soundOn
    setSoundOn(next)
    try { window.localStorage.setItem('maxaka.victory-sound', next ? 'on' : 'off') } catch { /* apenas nesta sessão */ }
    if (next) playVictorySound()
  }

  return (
    <div className={`victory-overlay ${showRanking ? 'victory-show-ranking' : ''} ${skipped ? 'victory-skipped' : ''}`} role="dialog" aria-modal="true" aria-labelledby="victory-title">
      <div className="victory-confetti" aria-hidden="true">{Array.from({ length: 20 }, (_, index) => <i key={index} style={{ '--confetti-index': index } as CSSProperties} />)}</div>
      <div className="victory-panel" ref={panelRef}>
        <div className="victory-toolbar">
          <span>MAXAKA · FIM DA PARTIDA</span>
          <button className="victory-sound" type="button" onClick={toggleSound} aria-pressed={soundOn} aria-label={soundOn ? 'Desativar som de vitória' : 'Ativar som de vitória'}>{soundOn ? <Volume2 size={18} /> : <VolumeX size={18} />} <span>{soundOn ? 'Som ligado' : 'Som desligado'}</span></button>
        </div>
        <div className="victory-intro">
          <div className="victory-trophy-wrap" aria-hidden="true"><Trophy className="victory-cup" strokeWidth={1.5} /><i /><i /><i /></div>
          <p className="victory-eyebrow">TEMOS UM VENCEDOR!</p>
          <h2 id="victory-title" ref={titleRef} tabIndex={-1}>{winner.name.toLocaleUpperCase('pt-PT')} <span>VENCEU!</span></h2>
          <p className="victory-winning-score"><strong><AnimatedScore value={winner.position} animate={!reducedMotion && !skipped} /></strong> pontos</p>
        </div>
        {!showRanking ? (
          <button className="victory-skip" type="button" onClick={() => { setSkipped(true); setShowRanking(true) }}>Saltar animação <ArrowRight size={15} /></button>
        ) : (
          <div className="victory-results">
            <div className="victory-results-heading"><h3>Classificação final</h3><span>{totalCorrectAnswers} conteúdos acertados no total</span></div>
            <div className="victory-table-scroll">
              <table className="victory-table">
                <thead><tr><th>Posição</th><th>Equipa</th><th>Acertos</th><th>Cartas concluídas</th>{hasChaosStatistics && <><th>Bónus</th><th>Cartas perfeitas</th><th>Desafios concluídos</th><th>Poderes usados</th></>}<th>Pontuação</th></tr></thead>
                <tbody>{top.map((team, index) => (
                  <tr key={team.id} className={`${team.isWinner ? 'victory-table-winner' : ''} victory-rank-row`} style={{ animationDelay: `${index * 110}ms` }}>
                    <td data-label="Posição"><span className={`victory-medal victory-medal-${team.rank}`}>{team.rank}º</span></td>
                    <th scope="row" data-label="Equipa">{team.name}{team.isWinner && <small>Vencedora</small>}</th>
                    <td data-label="Acertos">{team.correctAnswers}</td>
                    <td data-label="Cartas concluídas">{team.completedCards}</td>
                    {hasChaosStatistics && <><td data-label="Bónus">{team.bonusPoints ?? 0}</td><td data-label="Cartas perfeitas">{team.perfectCards ?? 0}</td><td data-label="Desafios concluídos">{team.challengesCompleted ?? 0}</td><td data-label="Poderes usados">{team.powersUsed ?? 0}</td></>}
                    <td data-label="Pontuação"><strong><AnimatedScore value={team.position} animate={!reducedMotion && !skipped} /></strong></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            {showOtherLeaders && <p className="victory-note">Mais conteúdos acertados: {leaders.map((team) => team.name).join(', ')} ({bestCorrect}). A vencedora é determinada pela condição do tabuleiro.</p>}
            <div className="victory-actions">
              <button className="button button-primary" type="button" onClick={onRestart} disabled={!canRestart}>{restarting ? 'A preparar partida…' : 'Jogar novamente'} <ArrowRight size={16} /></button>
              <button className="button button-secondary" type="button" onClick={onLobby}>{online ? 'Voltar à sala' : 'Voltar às equipas'}</button>
              <button className="button button-secondary" type="button" onClick={onMenu}>Voltar ao menu principal</button>
            </div>
            {notice && <p className="victory-note" role="status">{notice}</p>}
            {!canRestart && online && !restarting && <p className="victory-note">O anfitrião pode iniciar uma nova partida.</p>}
          </div>
        )}
      </div>
    </div>
  )
}
