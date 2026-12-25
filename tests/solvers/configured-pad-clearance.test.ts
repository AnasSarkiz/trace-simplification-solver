import { expect, test } from "bun:test"
import { ConnectivityMap } from "circuit-json-to-connectivity-map"
import { TraceSimplificationSolver } from "../../index"

const simplify = (gap: number): number => {
  const solver = new TraceSimplificationSolver({
    hdRoutes: [
      {
        connectionName: "signal",
        traceThickness: 0.1,
        viaDiameter: 0.3,
        vias: [],
        route: [
          { x: -1, y: 0, z: 0 },
          { x: -0.9, y: -0.1, z: 0 },
          { x: 0.9, y: -0.1, z: 0 },
          { x: 1, y: 0, z: 0 },
        ],
      },
    ],
    obstacles: [
      {
        type: "rect",
        center: { x: 0, y: 0.1 + 0.05 + gap },
        width: 0.2,
        height: 0.2,
        layers: ["top"],
        connectedTo: ["pad"],
      },
    ],
    connMap: new ConnectivityMap({}),
    colorMap: {},
    layerCount: 2,
    defaultViaDiameter: 0.3,
    useTraceWidthAwareClearance: true,
    enableVertexShortcuts: true,
    minTraceToPadEdgeClearance: 0.127,
  })
  solver.solve()
  expect(solver.solved).toBeTrue()
  return solver.simplifiedHdRoutes[0]!.route.length
}

test("width-aware shortcuts respect the board clearance on either side of 0.127 mm", (): void => {
  expect(simplify(0.1265)).toBeGreaterThan(2)
  expect(simplify(0.127)).toBe(2)
})
