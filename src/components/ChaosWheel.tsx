import { useEffect, useState, type CSSProperties } from 'react'
import { Ban, Brain, Clock3, Flame, RotateCw, Volume2, VolumeX, X, Zap, MessageSquare, Music, Hand, EyeOff, Users, Swords } from 'lucide-react'
import { chaosChallenges, type ChaosChallengeId } from '../game/chaos.ts'

type Props = {
  challenge: ChaosChallengeId | null
  phase: 'ready' | 'instructions' | 'memory' | 'active'
  revealAt?: number
  choices: readonly ChaosChallengeId[]
  canControl: boolean
  busy?: boolean
  required?: boolean
  onSpin: () => void
  onStart: () => void
  onTest?: (challenge: ChaosChallengeId) => void
}

const icons: Partial<Record<ChaosChallengeId, typeof Zap>> = { lightning: Zap, double: X, 'all-or-nothing': Flame, 'extra-time': Clock3, 'one-word': MessageSquare, sounds: Music, mime: Hand, mystery: EyeOff, switch: Users, memory: Brain, forbidden: Ban, duel: Swords }
const colors = ['#fd7101', '#fdd202', '#eea653', '#e8ddc6', '#ffd98c', '#e9a85f', '#f8d245', '#f3c7a1', '#f6e5bd', '#ffc484', '#f6da61']

export default function ChaosWheel({ challenge, phase, revealAt = 0, choices, canControl, busy = false, required = false, onSpin, onStart, onTest }: Props) {
  const [revealedKey, setRevealedKey] = useState('')
  const [sound, setSound] = useState(false)
  const key = `${challenge}:${revealAt}`
  useEffect(() => {
    if (phase !== 'instructions') return
    const timer = window.setTimeout(() => setRevealedKey(key), Math.max(0, revealAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [phase, key, revealAt])

  if (phase === 'active' || phase === 'memory') return null
  const index = challenge ? choices.findIndex((id) => id === challenge) : 0
  const selected = chaosChallenges.find((item) => item.id === challenge)
  const revealed = phase === 'instructions' && revealedKey === key
  const rotation = index < 0 || !choices.length ? 0 : 1800 - index * (360 / choices.length)
  const stops = choices.map((_, i) => `${colors[i % colors.length]} ${i * 100 / choices.length}% ${(i + 1) * 100 / choices.length}%`).join(', ')

  function spin() {
    if (sound) {
      try {
        const context = new AudioContext()
        const oscillator = context.createOscillator()
        const gain = context.createGain()
        oscillator.frequency.setValueAtTime(480, context.currentTime)
        oscillator.frequency.exponentialRampToValueAtTime(220, context.currentTime + 0.2)
        gain.gain.setValueAtTime(0.025, context.currentTime)
        gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.22)
        oscillator.connect(gain).connect(context.destination)
        oscillator.start(); oscillator.stop(context.currentTime + 0.22)
        oscillator.onended = () => { void context.close() }
      } catch { /* O desafio não depende de som. */ }
    }
    onSpin()
  }

  if (phase === 'instructions' && revealAt === 0 && selected) return (
    <section className="chaos-wheel-panel chaos-wheel-result" aria-label="Desafio conquistado" aria-live="polite">
      <strong>{selected.name}</strong><p>{selected.description}</p>
      {canControl ? <button className="button button-primary" type="button" disabled={busy} onClick={onStart}>COMEÇAR DESAFIO</button> : <p>À espera do jogador responsável.</p>}
    </section>
  )

  return (
    <section className="chaos-wheel-panel" aria-label="Roleta de desafios">
      <div className="chaos-wheel-heading"><strong>ROLETA DE DESAFIOS</strong><button type="button" className="chaos-wheel-sound" onClick={() => setSound(!sound)} aria-pressed={sound} aria-label={sound ? 'Desativar som da roleta' : 'Ativar som da roleta'}>{sound ? <Volume2 size={17} /> : <VolumeX size={17} />}</button></div>
      <div className="chaos-wheel-wrap">
        <span className="chaos-wheel-pointer" aria-hidden="true" />
        <div className={`chaos-wheel ${phase === 'instructions' ? 'chaos-wheel-spinning' : ''}`} style={{ '--wheel-angle': `${rotation}deg`, background: `conic-gradient(from ${-180 / choices.length}deg, ${stops})` } as CSSProperties} aria-hidden="true">
          {choices.map((id, i) => {
            const Icon = icons[id] ?? Zap
            const angle = 2 * Math.PI * i / choices.length
            return <span key={id} className="chaos-wheel-segment" style={{ left: `${50 + 34 * Math.sin(angle)}%`, top: `${50 - 34 * Math.cos(angle)}%` }}><Icon size={15} /><small>{chaosChallenges.find((item) => item.id === id)?.name}</small></span>
          })}
        </div>
      </div>
      {phase === 'instructions' ? (
        <div className="chaos-wheel-result" aria-live="polite">
          {revealed ? <><strong>{selected?.name}</strong><p>{selected?.description}</p></> : <p>A roleta está a girar…</p>}
          {canControl && <button className="button button-primary" type="button" disabled={!revealed || busy} onClick={onStart}>COMEÇAR DESAFIO</button>}
        </div>
      ) : (
        <div className="chaos-wheel-actions">
          {required && <p>A equipa conquistou esta roleta na ronda anterior.</p>}
          {canControl ? <><button className="button button-primary" type="button" disabled={busy} onClick={spin}><RotateCw size={16} /> GIRAR ROLETA</button>{!required && <button className="button button-secondary" type="button" disabled={busy} onClick={onStart}>Jogar sem desafio</button>}</> : <p>À espera do jogador responsável.</p>}
          {onTest && canControl && <details><summary>Testar um desafio</summary>{choices.map((id) => <button key={id} type="button" disabled={busy} onClick={() => onTest(id)}>{chaosChallenges.find((item) => item.id === id)?.name}</button>)}</details>}
        </div>
      )}
    </section>
  )
}
