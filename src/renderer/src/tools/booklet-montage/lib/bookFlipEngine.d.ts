export interface FlipPoint {
  x: number
  y: number
}

export interface PageFlipApi {
  flipNext(corner: 'top' | 'bottom'): void
  flipPrev(corner: 'top' | 'bottom'): void
  turnToPage(pageIndex: number): void
  startUserTouch(point: FlipPoint): void
  userMove(point: FlipPoint, isTouch: boolean): void
  userStop(point: FlipPoint, isSwipe?: boolean): void
}

export function mountBook(
  host: HTMLDivElement,
  width: number,
  height: number,
  onPageChange: (index: number) => void
): { book: PageFlipApi; dispose: () => void }
