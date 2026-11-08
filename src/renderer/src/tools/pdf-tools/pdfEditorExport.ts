/** Process edited pages in first-occurrence order while opening their document only once. */
export async function buildEditorOverlays<T extends { page: number }, R>(
  elements: readonly T[],
  withDocument: (
    work: (
      getDimensions: (page: number) => Promise<{ width: number; height: number }>
    ) => Promise<R[]>
  ) => Promise<R[]>,
  render: (
    page: number,
    elements: T[],
    dimensions: { width: number; height: number }
  ) => Promise<R>,
  signal?: AbortSignal
): Promise<R[]> {
  const pages = new Map<number, T[]>()
  for (const element of elements) {
    const group = pages.get(element.page)
    if (group) group.push(element)
    else pages.set(element.page, [element])
  }
  if (pages.size === 0) return []
  return withDocument(async (getDimensions) => {
    const overlays: R[] = []
    for (const [page, group] of pages) {
      signal?.throwIfAborted()
      const dimensions = await getDimensions(page)
      overlays.push(await render(page, group, dimensions))
    }
    return overlays
  })
}
