export interface CutterOverlapPiece {
  sheet: number
  bounds: { x: number; y: number; width: number; height: number }
}

export interface CutterOverlapRequest {
  pieces: CutterOverlapPiece[]
  reference: [number, number][]
}

export const MAX_RUST_CUTTER_PIECES = 64
