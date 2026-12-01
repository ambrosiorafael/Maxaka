export type TrackPosition = {
  x: number
  y: number
  isCorner: boolean
}

const regularTileSize = 10.5
const cornerTileSize = 12.5

function getSideProgress(positionInSide: number, sideSteps: number, span: number): number {
  if (sideSteps <= 1 || positionInSide === 0 || positionInSide === sideSteps) {
    return sideSteps > 0 ? positionInSide / sideSteps : 0
  }

  if (sideSteps === 2) return 0.5

  const cornerClearance = ((regularTileSize + cornerTileSize) / 2) / span
  return cornerClearance
    + (1 - 2 * cornerClearance) * (positionInSide - 1) / (sideSteps - 2)
}

export function createTrackPositions(boardLength: number): TrackPosition[] {
  const finishPosition = Number.isFinite(boardLength) ? Math.max(0, Math.floor(boardLength)) : 0
  const perimeterSteps = finishPosition + 1
  const baseSideSteps = Math.floor(perimeterSteps / 4)
  const extraSideSteps = perimeterSteps % 4
  const extraSideOrder = [0, 1, 2, 3]
  const sideSteps = Array.from(
    { length: 4 },
    (_, side) => baseSideSteps + (extraSideOrder.indexOf(side) < extraSideSteps ? 1 : 0),
  )
  const cornerPositions = new Set([0])
  let cornerPosition = 0

  sideSteps.forEach((steps) => {
    cornerPosition += steps
    if (cornerPosition <= finishPosition) cornerPositions.add(cornerPosition)
  })

  const fullSideSpan = regularTileSize + cornerTileSize + 6 * regularTileSize
  const edgeInset = (100 - fullSideSpan) / 2
  const oppositeEdge = 100 - edgeInset

  return Array.from({ length: finishPosition + 1 }, (_, position) => {
    let side = 0
    let sideStart = 0
    while (
      side < sideSteps.length - 1
      && (sideSteps[side] === 0 || position > sideStart + sideSteps[side]!)
    ) {
      sideStart += sideSteps[side] ?? 0
      side += 1
    }

    const sideLength = sideSteps[side] ?? 0
    const progress = getSideProgress(position - sideStart, sideLength, oppositeEdge - edgeInset)
    const span = oppositeEdge - edgeInset
    const x = side === 0
      ? edgeInset + span * progress
      : side === 1
        ? oppositeEdge
        : side === 2
          ? oppositeEdge - span * progress
          : edgeInset
    const y = side === 0
      ? oppositeEdge
      : side === 1
        ? oppositeEdge - span * progress
        : side === 2
          ? edgeInset
          : edgeInset + span * progress

    return { x, y, isCorner: cornerPositions.has(position) }
  })
}
