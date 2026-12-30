import {
  pointToBoxDistance,
  segmentToBoxMinDistance,
  pointToSegmentDistance,
} from "@tscircuit/math-utils"
import type { HighDensityRoute } from "../../types/high-density-types"
import type { Obstacle } from "../../types"
import { minimumDistanceBetweenSegments } from "../../utils/minimumDistanceBetweenSegments"
import { SingleSimplifiedPathSolver5 } from "./SingleSimplifiedPathSolver5_Deg45"
import { findClearTailPath } from "./findClearTailPath"

type Point = HighDensityRoute["route"][number]
export type OverlappingTail = {
  route: HighDensityRoute
  start: number
  points: Point[]
  overlap: number
  length: number
}

export const findOverlappingTail = (
  route: HighDensityRoute,
  pads: Obstacle[],
): OverlappingTail | undefined => {
  if (!pads.length || route.jumpers?.length || route.route.length < 3) return
  const end = route.route.at(-1)!
  const start = route.route.findLastIndex((p) => p.z !== end.z) + 1
  const points = route.route.slice(start)

  if (
    points.length < 3 ||
    points.some(
      (p, i) =>
        p.insideJumperPad ||
        p.toNextSegmentType ||
        p.toNextSegmentCircuitJsonMetadata ||
        (p.pcb_port_id && i > 0 && i < points.length - 1) ||
        (p.traceThickness !== undefined &&
          p.traceThickness !== route.traceThickness),
    )
  )
    return
  const radius = route.traceThickness / 2
  let overlap = -1
  for (const pad of pads) {
    if (!pad.__zLayers?.includes(end.z)) continue
    if (
      pointToBoxDistance(end, pad) < radius ||
      pointToBoxDistance(points[0], pad) < radius
    )
      return
    if (overlap >= 0) continue
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i]
      const b = points[i + 1]
      if (
        Math.max(a.x, b.x) < pad.center.x - pad.width / 2 - radius ||
        Math.min(a.x, b.x) > pad.center.x + pad.width / 2 + radius ||
        Math.max(a.y, b.y) < pad.center.y - pad.height / 2 - radius ||
        Math.min(a.y, b.y) > pad.center.y + pad.height / 2 + radius
      )
        continue
      if (segmentToBoxMinDistance(a, b, pad) < radius) {
        overlap = i
        break
      }
    }
  }
  if (overlap < 0) return
  const length = points
    .slice(1)
    .reduce(
      (sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y),
      0,
    )
  return { route, start, points, overlap, length }
}

type RepairOptions = Pick<
  ConstructorParameters<typeof SingleSimplifiedPathSolver5>[0],
  "obstacles" | "connMap" | "outline" | "minBoardEdgeClearance"
> & {
  tails: OverlappingTail[]
  routes: HighDensityRoute[]
  otherHdRoutes: readonly HighDensityRoute[]
  clearance: number
}

const touchesBranch = (
  tail: OverlappingTail,
  peer: HighDensityRoute,
): boolean => {
  const radius = tail.route.traceThickness / 2
  const start = tail.points[0]
  const end = tail.points.at(-1)!
  const anchored = (p: Point): boolean =>
    [start, end].some((q) => p.x === q.x && p.y === q.y && p.z === q.z)
  return tail.points.slice(1).some((b, i) => {
    const a = tail.points[i]
    if (
      peer.vias.some(
        (v) => pointToSegmentDistance(v, a, b) <= radius + peer.viaDiameter / 2,
      )
    )
      return true
    return peer.route.some((d, j) => {
      const c = peer.route[j - 1]
      if (!c || c.z !== a.z || d.z !== a.z || anchored(c) || anchored(d))
        return false
      const width = Math.max(
        c.traceThickness ?? peer.traceThickness,
        d.traceThickness ?? peer.traceThickness,
      )
      return minimumDistanceBetweenSegments(a, b, c, d) <= radius + width / 2
    })
  })
}

export const repairOverlappingTails = (options: RepairOptions): void => {
  const { tails, routes, otherHdRoutes, connMap, clearance } = options
  const sameNet = (a: HighDensityRoute, b: HighDensityRoute): boolean =>
    [a.connectionName, a.rootConnectionName].some(
      (id) =>
        id !== undefined &&
        [b.connectionName, b.rootConnectionName].some(
          (peer) =>
            peer !== undefined &&
            (peer === id || connMap.areIdsConnected(id, peer)),
        ),
    )
  const crossesConnectedPad = (tail: OverlappingTail): boolean => {
    const radius = tail.route.traceThickness / 2
    const [start] = tail.points
    const end = tail.points.at(-1)!
    return options.obstacles.some(
      (pad) =>
        pad.__zLayers?.includes(start.z) &&
        pointToBoxDistance(start, pad) > radius &&
        pointToBoxDistance(end, pad) > radius &&
        pad.connectedTo.some((id) =>
          connMap.areIdsConnected(tail.route.connectionName, id),
        ) &&
        tail.points
          .slice(1)
          .some(
            (b, i) => segmentToBoxMinDistance(tail.points[i], b, pad) <= radius,
          ),
    )
  }
  const ordered = tails
    .filter((tail) => !crossesConnectedPad(tail))
    .sort((a, b) => a.length - b.length)
  const repaired = new Set<OverlappingTail>()
  for (const [i, first] of ordered.entries()) {
    if (repaired.has(first)) continue
    for (const second of ordered.slice(i + 1)) {
      if (repaired.has(second)) continue
      const a = first.points[first.overlap]
      const b = second.points[second.overlap]
      if (
        a.z !== b.z ||
        minimumDistanceBetweenSegments(
          a,
          first.points[first.overlap + 1],
          b,
          second.points[second.overlap + 1],
        ) >
          2 * clearance +
            first.route.traceThickness +
            second.route.traceThickness ||
        sameNet(first.route, second.route)
      )
        continue
      const peers = [
        ...otherHdRoutes,
        ...routes.filter((r) => r !== first.route && r !== second.route),
      ]
      if (
        [first, second].some((t) =>
          peers.some((p) => sameNet(t.route, p) && touchesBranch(t, p)),
        )
      )
        continue
      const reroute = (
        tail: OverlappingTail,
        peer: HighDensityRoute,
      ): HighDensityRoute | undefined => {
        const searchMargin = Math.min(
          tail.length / 4,
          8 * (clearance + tail.route.traceThickness / 2),
        )
        const solver = new SingleSimplifiedPathSolver5({
          inputRoute: { ...tail.route, route: tail.points },
          otherHdRoutes: [...peers, peer],
          obstacles: options.obstacles,
          connMap,
          colorMap: {},
          useTraceWidthAwareClearance: true,
          clearance,
          outline: options.outline,
          minBoardEdgeClearance: options.minBoardEdgeClearance,
          searchMargin,
        })
        const path = findClearTailPath({
          points: tail.points,
          solver,
          maxLength: tail.length,
          searchMargin,
          peerPoints: peer.route.filter((p) => p.z === a.z),
          peerWidth: peer.traceThickness,
        })
        if (path)
          return {
            ...tail.route,
            route: [...tail.route.route.slice(0, tail.start), ...path],
          }
      }
      // Keep the second route's fixed prefix and drills while searching.
      // Commit neither path unless both clear every stationary obstacle.
      const firstResult = reroute(first, {
        ...second.route,
        route: second.route.route.slice(0, second.start + 1),
      })
      if (!firstResult) continue
      const secondResult = reroute(second, firstResult)
      if (!secondResult) continue
      routes[routes.indexOf(first.route)] = firstResult
      routes[routes.indexOf(second.route)] = secondResult
      repaired.add(first)
      repaired.add(second)
      break
    }
  }
}
