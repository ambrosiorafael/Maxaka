import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createTrackPositions } from './boardTrackLayout.ts'

describe('MAXAKA board track layout', () => {
  it('places 32 cells evenly across a 31-step square track', () => {
    const positions = createTrackPositions(31)
    const cornerIndices = positions.flatMap((position, index) => position.isCorner ? [index] : [])

    assert.equal(positions.length, 32)
    assert.deepEqual(cornerIndices, [0, 8, 16, 24])
    assert.equal(new Set(positions.map(({ x, y }) => `${x},${y}`)).size, positions.length)

    const [bottomLeft, bottomRight, topRight, topLeft] = cornerIndices.map((index) => positions[index]!)
    assert.equal(bottomLeft!.y, bottomRight!.y)
    assert.equal(topLeft!.y, topRight!.y)
    assert.equal(bottomLeft!.x, topLeft!.x)
    assert.equal(bottomRight!.x, topRight!.x)
    assert.equal(positions[31]!.x, bottomLeft!.x)

    const edges = [
      positions.slice(0, 9),
      positions.slice(8, 17),
      positions.slice(16, 25),
      [...positions.slice(24), positions[0]!],
    ]

    for (const edge of edges) {
      for (let index = 0; index < edge.length - 1; index += 1) {
        const current = edge[index]!
        const next = edge[index + 1]!
        const touchingDistance = ((current.isCorner ? 12.5 : 10.5) + (next.isCorner ? 12.5 : 10.5)) / 2
        assert.ok(Math.abs(Math.hypot(next.x - current.x, next.y - current.y) - touchingDistance) < 1e-8)
      }
    }

    for (let index = 0; index < positions.length; index += 1) {
      const current = positions[index]!
      const next = positions[(index + 1) % positions.length]!
      const minimumGap = ((current.isCorner ? 12.5 : 10.5) + (next.isCorner ? 12.5 : 10.5)) / 2
      assert.ok(Math.hypot(next.x - current.x, next.y - current.y) >= minimumGap)
    }
  })

  it('keeps short tracks valid without introducing duplicate tile positions', () => {
    const positions = createTrackPositions(2)

    assert.equal(positions.length, 3)
    assert.equal(new Set(positions.map(({ x, y }) => `${x},${y}`)).size, positions.length)
  })
})
