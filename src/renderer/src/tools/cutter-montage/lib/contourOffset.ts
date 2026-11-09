import ClipperLib from 'clipper-lib'
import { runRustLayout } from '../../../rust-layout/engine'

export function offsetCutContours(
  paths: ClipperLib.Paths,
  delta: number,
  tolerance: number
): ClipperLib.Paths {
  const output: ClipperLib.Paths = []
  if (delta > 0) {
    // Use the legacy angular parameters, including its original π precision.
    const steps = 3.14159265358979 / Math.acos(1 - Math.min(tolerance, delta * 0.25) / delta)
    const stepAngle = 6.28318530717959 / steps
    const rust = runRustLayout('roundOffsets', {
      paths,
      delta,
      sine: Math.sin(stepAngle),
      cosine: Math.cos(stepAngle),
      stepsPerRad: steps / 6.28318530717959
    })
    if (Array.isArray(rust)) {
      const union = new ClipperLib.Clipper(0)
      union.AddPaths(rust as ClipperLib.Paths, ClipperLib.PolyType.ptSubject, true)
      const positive = ClipperLib.PolyFillType.pftPositive
      if (union.Execute(ClipperLib.ClipType.ctUnion, output, positive, positive)) return output
    }
  }
  const offsetter = new ClipperLib.ClipperOffset(2, tolerance)
  offsetter.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon)
  offsetter.Execute(output, delta)
  return output
}
