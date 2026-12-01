export type RankingTeam = {
  id: number
  name: string
  color: string
  position: number
  correctAnswers: number
  completedCards: number
  bonusPoints?: number
  perfectCards?: number
  powersUsed?: number
  challengesCompleted?: number
}

export type RankingEntry = RankingTeam & { rank: number; isWinner: boolean }

export function rankTeams(teams: readonly RankingTeam[], winnerTeamId: number | null): RankingEntry[] {
  const ordered = [...teams].sort((a, b) =>
    Number(b.id === winnerTeamId) - Number(a.id === winnerTeamId)
    || b.position - a.position
    || a.id - b.id,
  )
  return ordered.map((team, index) => {
    const previous = ordered[index - 1]
    const tied = previous && previous.position === team.position
      && previous.id !== winnerTeamId && team.id !== winnerTeamId
    const rank = tied ? ordered.findIndex((entry) => entry.position === team.position && entry.id !== winnerTeamId) + 1 : index + 1
    return { ...team, rank, isWinner: team.id === winnerTeamId }
  })
}
