import { useState } from 'react'
import type { ChaosPowerId } from '../game/chaos.ts'

const powers: Record<ChaosPowerId, { name: string; description: string }> = {
  freeze: { name: 'Congelar', description: 'Suspende o cronómetro durante cinco segundos.' },
  multiplier: { name: 'Multiplicador', description: 'Duplica os pontos dos acertos nesta ronda.' },
  'extra-time': { name: 'Tempo extra', description: 'Acrescenta dez segundos à ronda.' },
  'new-card': { name: 'Nova carta', description: 'Troca a carta antes de revelar os conteúdos.' },
  lifeline: { name: 'Salva-vidas', description: 'Revela a pista escrita do conteúdo selecionado, quando existir.' },
}

type Props = {
  inventory: readonly ChaosPowerId[]
  canUse: boolean
  canReplace: boolean
  canLifeline: boolean
  onUse: (power: ChaosPowerId) => void
  onTestGrant?: (power: ChaosPowerId) => void
}

export default function ChaosPowers({ inventory, canUse, canReplace, canLifeline, onUse, onTestGrant }: Props) {
  const [selected, setSelected] = useState<ChaosPowerId | null>(null)
  return (
    <section className="chaos-powers" aria-label="Poderes da equipa ativa">
      <strong>PODERES · {inventory.length}/3</strong>
      {inventory.length === 0 ? <p>Ainda não tens poderes.</p> : (
        <div className="chaos-powers-list">
          {inventory.map((power, index) => <button key={`${power}-${index}`} type="button" disabled={power === 'new-card' ? !canReplace : !canUse || (power === 'lifeline' && !canLifeline)} onClick={() => setSelected(power)}>{powers[power].name}</button>)}
        </div>
      )}
      {selected && (selected === 'new-card' ? canReplace : canUse && (selected !== 'lifeline' || canLifeline)) && (
        <div className="chaos-power-confirm" role="group" aria-label={`Confirmar ${powers[selected].name}`}>
          <strong>{powers[selected].name}</strong><p>{powers[selected].description}</p>
          <button className="button button-primary" type="button" onClick={() => { onUse(selected); setSelected(null) }}>Usar poder</button>
          <button className="button button-secondary" type="button" onClick={() => setSelected(null)}>Cancelar</button>
        </div>
      )}
      {onTestGrant && <details className="chaos-powers-test"><summary>Adicionar poder para teste</summary>{(Object.keys(powers) as ChaosPowerId[]).map((power) => <button key={power} type="button" disabled={inventory.length >= 3} onClick={() => onTestGrant(power)}>{powers[power].name}</button>)}</details>}
    </section>
  )
}
