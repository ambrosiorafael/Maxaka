import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'

export default function ChaosEventNotice({ teamId, label }: { teamId: number; label: string }) {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const timeout = window.setTimeout(() => setVisible(false), 3500)
    return () => window.clearTimeout(timeout)
  }, [])
  if (!visible) return null
  return <div className="chaos-event-notice" role="status"><Sparkles size={18} aria-hidden="true" /><span>Equipa {teamId} · {label}</span></div>
}
