export type AvatarOption = {
  id: string
  name: string
}

export type AvatarCategory = {
  id: string
  label: string
  avatars: AvatarOption[]
}

export const defaultAvatar = 'maxaka-01'

export const avatarCategories: AvatarCategory[] = [
  {
    id: 'pessoas',
    label: 'Pessoas',
    avatars: [
      { id: 'maxaka-01', name: 'Aventureiro' },
      { id: 'maxaka-02', name: 'Exploradora' },
      { id: 'maxaka-03', name: 'Inventor' },
      { id: 'maxaka-04', name: 'Artista' },
      { id: 'maxaka-05', name: 'Viajante' },
      { id: 'maxaka-06', name: 'Desportista' },
    ],
  },
  {
    id: 'aventura',
    label: 'Aventura',
    avatars: [
      { id: 'maxaka-07', name: 'Caminhante' },
      { id: 'maxaka-08', name: 'Navegadora' },
      { id: 'maxaka-09', name: 'Cientista' },
      { id: 'maxaka-10', name: 'Músico' },
      { id: 'maxaka-11', name: 'Guardião' },
      { id: 'maxaka-12', name: 'Capitã' },
    ],
  },
  {
    id: 'expressões',
    label: 'Expressões',
    avatars: [
      { id: 'maxaka-13', name: 'Curioso' },
      { id: 'maxaka-14', name: 'Confiante' },
      { id: 'maxaka-15', name: 'Surpresa' },
      { id: 'maxaka-16', name: 'Pensador' },
      { id: 'maxaka-17', name: 'Sorridente' },
      { id: 'maxaka-18', name: 'Concentrado' },
    ],
  },
  {
    id: 'natureza',
    label: 'Natureza',
    avatars: [
      { id: 'maxaka-19', name: 'Lobito' },
      { id: 'maxaka-20', name: 'Raposa' },
      { id: 'maxaka-21', name: 'Coruja' },
      { id: 'maxaka-22', name: 'Leão' },
      { id: 'maxaka-23', name: 'Girafa' },
      { id: 'maxaka-24', name: 'Panda' },
    ],
  },
  {
    id: 'criatividade',
    label: 'Criatividade',
    avatars: [
      { id: 'maxaka-25', name: 'Contadora de histórias' },
      { id: 'maxaka-26', name: 'Construtor' },
      { id: 'maxaka-27', name: 'Inventora' },
      { id: 'maxaka-28', name: 'Fotógrafo' },
      { id: 'maxaka-29', name: 'Jardineira' },
      { id: 'maxaka-30', name: 'Explorador' },
    ],
  },
  {
    id: 'energia',
    label: 'Energia',
    avatars: [
      { id: 'maxaka-31', name: 'Corredora' },
      { id: 'maxaka-32', name: 'Ciclista' },
      { id: 'maxaka-33', name: 'Dançarino' },
      { id: 'maxaka-34', name: 'Nadadora' },
      { id: 'maxaka-35', name: 'Skatista' },
      { id: 'maxaka-36', name: 'Capitão' },
    ],
  },
]

export const avatarOptions = avatarCategories.flatMap((category) => category.avatars)
export const avatarValues = new Set(avatarOptions.map(({ id }) => id))

// O servidor publicado anteriormente reconhece apenas estes avatares em emoji.
// Mantemos um valor diferente para cada escolha até o servidor ser atualizado.
const legacyAvatars = [
  '😀', '😎', '🥳', '🤓', '🤠', '🧐', '😇', '🤩', '🥸', '😏', '🤗', '🤫',
  '🤯', '😜', '😴', '🫡', '🦸', '🦹', '🧙', '🧝', '🧛', '🧟', '🧞', '👑',
  '🤖', '👽', '👻', '💀', '🎅', '🐯', '🦁', '🐺', '🦊', '🐼', '🐻', '🐸',
] as const

export function getLegacyAvatar(value: string): string | undefined {
  const index = avatarOptions.findIndex(({ id }) => id === value)
  return index >= 0 ? legacyAvatars[index] : undefined
}

export function isAvatar(value: string): boolean {
  return avatarValues.has(value)
}

export function getAvatarUrl(value: string): string | null {
  const legacyIndex = legacyAvatars.findIndex((avatar) => avatar === value)
  const avatarId = isAvatar(value) ? value : avatarOptions[legacyIndex]?.id
  if (!avatarId) return null
  return `https://api.dicebear.com/9.x/adventurer/svg?seed=${encodeURIComponent(avatarId)}&backgroundColor=fff1df`
}
