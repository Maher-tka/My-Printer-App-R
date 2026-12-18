import { useEffect, useState, type DragEvent } from 'react'
import { useLanguage } from '@/i18n/useLanguage'
import type { AppRoute } from '@/types/navigation'
import { isFileDropTool, toolDropFormats, type FileDropTool } from './toolFileDrop'

export interface ToolDropTargetsProps {
  onDropToolFiles?: (route: FileDropTool, files: File[]) => void
  fileDropBusy?: boolean
}

export function useToolDropTargets({ onDropToolFiles, fileDropBusy }: ToolDropTargetsProps) {
  const { t } = useLanguage()
  const [dragRoute, setDragRoute] = useState<FileDropTool | null>(null)

  useEffect(() => {
    const reset = (): void => setDragRoute(null)
    window.addEventListener('drop', reset, true)
    window.addEventListener('dragend', reset)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('drop', reset, true)
      window.removeEventListener('dragend', reset)
      window.removeEventListener('blur', reset)
    }
  }, [])

  function dropProps(route: AppRoute, locked = false) {
    const tool = isFileDropTool(route) && onDropToolFiles && !locked ? route : null
    const hint = t(
      fileDropBusy
        ? 'Wait for the current import to finish.'
        : tool === 'card-montage'
          ? 'Drop one file, or two files for the front and back.'
          : 'Drop files to import'
    )
    const dragOver = (event: DragEvent<HTMLButtonElement>): void => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = tool && !fileDropBusy ? 'copy' : 'none'
      setDragRoute(fileDropBusy ? null : tool)
    }
    return {
      'aria-description': tool ? `${hint} · ${toolDropFormats[tool]}` : undefined,
      'data-file-drop-tool': tool ?? undefined,
      onDragEnter: dragOver,
      onDragOver: dragOver,
      onDragLeave(event: DragEvent<HTMLButtonElement>) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDragRoute((current) => (current === route ? null : current))
      },
      onDrop(event: DragEvent<HTMLButtonElement>) {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        setDragRoute(null)
        if (tool && !fileDropBusy) onDropToolFiles?.(tool, Array.from(event.dataTransfer.files))
      }
    }
  }
  return { dragRoute, dropProps }
}
