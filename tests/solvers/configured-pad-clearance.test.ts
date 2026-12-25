import { expect, test } from "bun:test"
import { ConnectivityMap } from "circuit-json-to-connectivity-map"
import { TraceSimplificationSolver } from "../../index"

test.each([
  { gap: 0.1265, direct: false },
  { gap: 0.127, direct: true },
])(
  "shortcut with a $gap mm gap and a 0.127 mm minimum",
  ({ gap, direct }): void => {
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
    const route = solver.simplifiedHdRoutes[0]!.route
    expect(route.length === 2).toBe(direct)
  },
)
