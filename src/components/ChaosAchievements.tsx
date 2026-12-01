import { Award } from 'lucide-react'
import { chaosAchievementNames, type ChaosAchievementId } from '../game/chaos.ts'

export default function ChaosAchievements({ achievements }: { achievements: readonly ChaosAchievementId[] }) {
  if (!achievements.length) return null
  return <section className="chaos-achievements" aria-label="Conquistas nesta partida"><strong>CONQUISTAS DA EQUIPA</strong><div>{achievements.map((id) => <span key={id}><Award size={14} aria-hidden="true" />{chaosAchievementNames[id]}</span>)}</div></section>
}
