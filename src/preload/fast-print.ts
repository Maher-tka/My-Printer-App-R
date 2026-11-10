import { contextBridge, ipcRenderer } from 'electron'
import type { FastPrintSubmitOptions } from '../shared/fast-print.js'
import type { IdPrintDraft } from '../shared/fast-print-id.js'

contextBridge.exposeInMainWorld('fastPrint', {
  source: () => ipcRenderer.invoke('fast-print:source'),
  readRustLayout: (): Promise<Uint8Array | null> => ipcRenderer.invoke('layout:rust-wasm'),
  file: (index: number) => ipcRenderer.invoke('fast-print:file', index),
  sheet: (png: string, size?: { widthMm: number; heightMm: number }) =>
    ipcRenderer.invoke('fast-print:sheet', png, size),
  submit: (options?: FastPrintSubmitOptions) => ipcRenderer.invoke('fast-print:submit', options),
  finish: (error?: string) => ipcRenderer.invoke('fast-print:finish', error),
  back: (draft: IdPrintDraft) => ipcRenderer.invoke('fast-print:back', draft),
  saveIdDraft: (draft: IdPrintDraft) => ipcRenderer.invoke('fast-print:save-id', draft),
  selectIdPrinter: (printer: string, draft: IdPrintDraft) =>
    ipcRenderer.invoke('fast-print:id-printer', printer, draft),
  selectIdPreset: (id: string, draft: IdPrintDraft) =>
    ipcRenderer.invoke('fast-print:id-preset', id, draft)
})
