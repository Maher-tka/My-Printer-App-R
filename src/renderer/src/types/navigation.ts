export type AppRoute =
  | 'pdf-tools'
  | 'dashboard'
  | 'booklet-montage'
  | 'hardcover-cover'
  | 'cutter-montage'
  | 'card-montage'
  | 'montage'
  | 'roller-montage'
  | 'sequential-number'
  | 'jobs'
  | 'exports'
  | 'app-health'
  | 'quality-lab'
  | 'license'
  | 'settings'

export interface PageMeta {
  title: string
  subtitle: string
}
