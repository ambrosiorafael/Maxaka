import { Award } from 'lucide-react'
import { chaosAchievementNames, type ChaosAchievementId } from '../game/chaos.ts'

export default function ChaosAchievements({ achievements, history = [] }: { achievements: readonly ChaosAchievementId[]; history?: readonly ChaosAchievementId[] }) {
  if (!achievements.length && !history.length) return null
  return <>
    {achievements.length > 0 && <section className="chaos-achievements" aria-label="Conquistas nesta partida"><strong>CONQUISTAS DA EQUIPA</strong><div>{achievements.map((id) => <span key={id}><Award size={14} aria-hidden="true" />{chaosAchievementNames[id]}</span>)}</div></section>}
    {history.length > 0 && <section className="chaos-achievements" aria-label="Histórico de conquistas neste dispositivo"><strong>HISTÓRICO NESTE DISPOSITIVO</strong><div>{history.map((id) => <span key={id}><Award size={14} aria-hidden="true" />{chaosAchievementNames[id]}</span>)}</div></section>}
  </>
}
