import {
  BookOpen,
  CreditCard,
  Files,
  Hash,
  LayoutGrid,
  PenLine,
  Scroll,
  SquareStack
} from 'lucide-react'
import { printerTools } from './app-data'
import type { FileDropTool } from '@/tools/shared/toolFileDrop'

// Keep the rail, dashboard and Quick Open in the same order.
const workspaceInfo = {
  montage: {
    icon: LayoutGrid,
    keywords: 'pdf png jpeg image a4 a3 custom sheets gap spacing cut contour cards'
  },
  'roller-montage': {
    icon: Scroll,
    keywords: 'roll rouleau mimaki rasterlink plotter nesting rotate flip space ai pdf jpg png'
  },
  'card-montage': {
    icon: CreditCard,
    keywords: 'business card cards carte visite montage imposition pdf image a4 8.8 5.6'
  },
  'booklet-montage': { icon: BookOpen, keywords: 'pdf imposition print' },
  'hardcover-cover': { icon: SquareStack, keywords: 'cover spine pdf board' },
  'cutter-montage': { icon: PenLine, keywords: 'cut plotter nesting pieces' },
  'sequential-number': {
    icon: Hash,
    keywords: 'ticket invoice facture numbering serial batch duplex stub raffle'
  },
  'pdf-tools': { icon: Files, keywords: 'document conversion join reduce size' }
} satisfies Record<FileDropTool | 'pdf-tools', unknown>

export type WorkspaceRoute = keyof typeof workspaceInfo

export const workspaces = (Object.keys(workspaceInfo) as WorkspaceRoute[]).map((route) => {
  const tool = printerTools.find((item) => item.route === route)!
  return {
    ...tool,
    route,
    label: route === 'hardcover-cover' ? 'Hardcover Cover' : tool.shortTitle,
    ...workspaceInfo[route]
  }
})
