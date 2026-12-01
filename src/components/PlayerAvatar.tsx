import { UserRound } from 'lucide-react'
import { useState } from 'react'
import { getAvatarUrl } from '../game/avatars.ts'

type PlayerAvatarProps = {
  avatar: string
  name?: string
  className?: string
}

export default function PlayerAvatar({ avatar, name = '', className = '' }: PlayerAvatarProps) {
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null)
  const failed = failedAvatar === avatar
  const imageUrl = getAvatarUrl(avatar)

  if (!imageUrl || failed) {
    return (
      <span className={`player-avatar player-avatar-fallback ${className}`} aria-hidden="true">
        <UserRound />
      </span>
    )
  }

  return (
    <img
      className={`player-avatar ${className}`}
      src={imageUrl}
      alt={name ? `Avatar de ${name}` : ''}
      loading="lazy"
      decoding="async"
      onError={() => setFailedAvatar(avatar)}
    />
  )
}
