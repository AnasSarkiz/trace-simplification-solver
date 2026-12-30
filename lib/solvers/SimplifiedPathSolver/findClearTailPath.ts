import { applyToPoint, rotate } from "transformation-matrix"
import { getBoundsFromPoints } from "@tscircuit/math-utils"
import type { HighDensityRoute } from "../../types/high-density-types"
import { calculate45DegreePaths } from "../../utils/calculate45DegreePaths"
import type { SingleSimplifiedPathSolver5 } from "./SingleSimplifiedPathSolver5_Deg45"

type Point = HighDensityRoute["route"][number]
const distance = (a: Point, b: Point): number =>
  Math.hypot(a.x - b.x, a.y - b.y)

const getDirections = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    applyToPoint(rotate(((2 * i + 1) * Math.PI) / count), {
      x: 1 / Math.cos(Math.PI / count),
      y: 0,
    }),
  )
const viaDirections = getDirections(8)
const padDirections = getDirections(16)

// Search a bounded visibility graph. Adjacent vertices of a circumscribed
// polygon clear the copper even along the chord between them.
export const findClearTailPath = ({
  points,
  solver,
  maxLength,
  searchMargin,
  peerPoints,
  peerWidth,
}: {
  points: Point[]
  solver: SingleSimplifiedPathSolver5
  maxLength: number
  searchMargin: number
  peerPoints: Point[]
  peerWidth: number
}): Point[] | undefined => {
  const start = points[0]
  const end = points.at(-1)!
  const { z } = start
  if (
    !solver.isValidPathSegment(start, start) ||
    !solver.isValidPathSegment(end, end)
  )
    return
  const bounds = getBoundsFromPoints(points)!
  const margin = solver.OBSTACLE_MARGIN + solver.inputRoute.traceThickness / 2
  const vertices: Point[] = [end]
  const addRing = ({
    center,
    radius,
    width = 0,
    height = 0,
  }: {
    center: Pick<Point, "x" | "y">
    radius: number
    width?: number
    height?: number
  }): void => {
    for (const direction of width || height ? padDirections : viaDirections) {
      const x =
        center.x +
        (Math.sign(direction.x) * width) / 2 +
        direction.x * (radius + 1e-5)
      const y =
        center.y +
        (Math.sign(direction.y) * height) / 2 +
        direction.y * (radius + 1e-5)
      if (
        x < bounds.minX - searchMargin ||
        x > bounds.maxX + searchMargin ||
        y < bounds.minY - searchMargin ||
        y > bounds.maxY + searchMargin
      )
        continue
      const point = { x, y, z }
      if (
        distance(start, point) + distance(point, end) < maxLength &&
        solver.isValidPathSegment(point, point)
      )
        vertices.push(point)
    }
  }
  for (const pad of solver.filteredObstacles) {
    if (pad.__zLayers?.includes(z))
      addRing({
        center: pad.center,
        width: pad.width,
        height: pad.height,
        radius: margin,
      })
  }
  for (const via of solver.filteredVias)
    addRing({ center: via, radius: margin + via.diameter / 2 })
  for (const center of peerPoints)
    addRing({ center, radius: margin + peerWidth / 2 })

  // Bound the quadratic visibility search on dense boards.
  if (vertices.length > 256) return
  const costs = new Map<Point, number>([[start, 0]])
  const previous = new Map<Point, Point>()
  const open = [start]
  const estimate = (p: Point): number => costs.get(p)! + distance(p, end)
  while (open.length) {
    open.sort((a, b) => estimate(b) - estimate(a))
    const current = open.pop()!
    const cost = costs.get(current)!
    const finish =
      current === end
        ? [end]
        : calculate45DegreePaths(current, end)
            .map((path) => [current, { ...path[1], z }, end])
            .find(
              (path) =>
                cost + distance(current, path[1]) + distance(path[1], end) <
                  maxLength && solver.isValidPath(path),
            )
    if (finish) {
      const path = finish
      if (
        path.length === 3 &&
        (distance(current, path[1]) === 0 || distance(path[1], end) === 0)
      )
        path.splice(1, 1)
      while (previous.has(path[0])) path.unshift(previous.get(path[0])!)
      return path
    }
    for (const next of vertices) {
      const length = cost + distance(current, next)
      if (
        length >= (costs.get(next) ?? Infinity) ||
        length + distance(next, end) >= maxLength ||
        !solver.isValidPathSegment(current, next)
      )
        continue
      if (!costs.has(next)) open.push(next)
      costs.set(next, length)
      previous.set(next, current)
    }
  }
}
