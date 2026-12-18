export interface ArtworkSelection {
  ids: Set<string>
  anchor: string
  focus: string
}

export function selectRow(
  order: string[],
  current: ArtworkSelection,
  id: string,
  toggle = false,
  range = false
): ArtworkSelection {
  const ids = new Set(toggle ? current.ids : [])
  const from = order.indexOf(current.anchor)
  const to = order.indexOf(id)
  if (range && from >= 0 && to >= 0) {
    for (let i = Math.min(from, to); i <= Math.max(from, to); i++) ids.add(order[i])
    return { ids, anchor: current.anchor, focus: id }
  }
  if (toggle && ids.has(id)) ids.delete(id)
  else if (id) ids.add(id)
  return { ids, anchor: id, focus: id }
}
