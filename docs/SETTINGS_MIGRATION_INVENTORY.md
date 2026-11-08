# Settings and data migration inventory

Source-code audit of the App-R working copy, 7 November 2026. This describes the
inspected code, not the contents of any user's machine. The live original and
workshop data were not read. Electron startup and the App-R isolation are not
yet verified, so none of these entries is evidence that migration works.

## Application preferences and shop data

| Item | Observed storage | Migration and backup status |
| --- | --- | --- |
| Language | Renderer local storage: `my-printer-app.language.v1` (`src/renderer/src/i18n/language.ts`) | Not in the shop backup envelope. Portable-settings format currently accepts it, but the legacy export utility requires the value to be supplied; it does not extract it from Chromium storage. |
| App appearance | Renderer local storage: `my-printer-app.appearance.v1` (`src/renderer/src/appearance/theme.ts`) | Not in shop backup. The current export utility takes an explicitly supplied value. A native Fast Print appearance file is separate. |
| Performance preset | Renderer local storage: `my-printer-app.performance-preset` (`src/renderer/src/performance/performanceSettings.ts`) | Not in the observed shop backup or the current portable-settings schema. Preserve and validate its recognized preset values in a future migration. |
| Hardcover production preset | Renderer local storage: `my-printer-app.hardcover-production-preset.v1` (`src/renderer/src/tools/hardcover-cover/hooks/useHardcoverProject.ts`) | Not in the observed shop backup or current portable schema. Contains production dimensions and needs validation and comparison after transfer. |
| Custom cover templates | Renderer local storage: `my-printer-app.cover-templates.v1` (same hook) | Not in the observed shop backup or portable schema. Templates require their own validation, including content and any referenced resources. |
| Jobs and customers | Renderer local storage: `my-printer-app.jobs.v1` and `my-printer-app.customers.v1` | Included in version 1 shop backups, subject to validation and maximum 1,000 records each. Treat these as business data, not generic settings. |
| Automatic-backup date | Renderer local storage: `my-printer-app.last-auto-backup.v1` | Scheduling state, not shop data; do not assume copying it is useful. |

Searches found the listed explicit local-storage calls; this is not proof that
all settings or browser persistence mechanisms have been inventoried. Values
embedded in open projects or native components require separate inspection.

## Printing and Windows integration

The legacy Fast Print root is `%LOCALAPPDATA%\MaherTka\FastPrint` in the
inspected Windows code. Do not write there from App-R while isolating it.

- `preferences.json` stores preferred printer names and option-to-preset
  assignments. Preset IDs in it are references, not driver settings.
- `profiles/<id>.json` holds preset metadata and Windows driver-specific bytes.
  `scripts/fast-print-profiles.ps1` uses Windows DPAPI `CurrentUser` protection
  and checks the printer driver fingerprint when reading the bytes. Another
  Windows account, PC, printer or driver cannot be presumed compatible.
- `preset-order.json` stores preset ordering; `last-printer.json` remembers the
  last selected printer; `last-settings/<hash>.json` remembers per-printer
  settings, including CurrentUser-protected driver bytes. These are separate
  from `preferences.json`.
- `appearance.json` controls the native Fast Print appearance separately from
  the renderer appearance preference. `printer-icons` and `preset-icons` hold
  native customization images. Preset icons and order refer to preset identity.
- Native Fast Print and PowerShell also access Windows shell registry entries.
  Registry changes and installed printer drivers are machine-specific and are
  not equivalent to a portable settings file.
- The current experimental exporter reads preference assignments and selected
  preset metadata only; it excludes protected driver data and does not export
  ordering, icons, last settings or all application preferences. Its restore
  planner clears preset IDs. It is not an integrated or verified restore.

Evidence: `src/main/printer-preferences.ts`, `scripts/fast-print-profiles.ps1`,
`src/native/FastPrint.cs`, `src/native/FastPrintLastSettings.cs`,
`src/native/FastPrintPresetOrder.cs`, `src/native/FastPrintUi.cs`, and
`scripts/fast-print-menu.ps1`.

## Projects, recovery and backup

- User-selected project files contain project-specific settings and content.
  Booklet payloads include sheet settings, page state and sources; cutter
  payloads include sheet settings, export settings, sources, pieces and layout;
  hardcover payloads contain serialized project state. These are distinct from
  global app preferences (`src/renderer/src/projects/projectFiles.ts`).
- Electron `userData` holds `recent-projects.json`, `export-history.json`,
  `autosaves/` and `backups/` (`src/main/project-persistence.ts` and
  `src/main/release-runtime.ts`). Recent project entries are paths, so moving
  the app to another PC does not automatically make those paths valid.
- Version 1 shop backups contain sanitized jobs, customers, export history
  (up to 200 entries), and up to 20 candidate linked/recent project files.
  Candidate project paths that cannot be read or fail validation are skipped;
  a backup is not proof that every project or original artwork file is covered.
  The restore flow asks for a project destination and chooses available names,
  updates recent-project entries and remaps restored job links where possible.
- The backup schema does **not** contain global language, theme, performance,
  hardcover templates or printer preferences/preset files. It also does not
  include autosaves as such. Verify actual backup coverage with safe sample
  files before making any transfer guarantee.
- Fast Print ID drafts and reviewed Polaroid files occur in per-request session
  directories and may contain customer images. They are not generic settings
  and should not be exported as part of a configuration file by default.

Evidence: `src/shared/shop-backup-validation.ts`,
`src/renderer/src/backup/shopBackup.ts`, `src/main/release-runtime.ts`,
`src/main/fast-print-id-draft.ts`, and `src/main/fast-print-polaroid-cache.ts`.

## Account and license state

`account-state.json`, `online-account-session.json`, `license-state.json` and
`license-integrity.key` live under Electron `userData` in the inspected code.
These can contain sensitive or machine-bound authorization material; exclude
them from ordinary settings exports. Account sign-in, device authorization and
limits must use an independently designed and tested process. Never assume a
copied configuration grants a license or access to another PC.

## Remaining work

1. Inventory all remaining per-tool settings and determine whether they live in
   project files, in memory, local storage, or other native locations.
2. Validate portable categories and versioned schemas without copying account
   secrets or treating customer data as settings. Bind any staging endpoint to
   verified App-R `userData`, not an arbitrary caller-provided directory.
3. Build an explicit import preview and destination backup; map installed
   printer names and flag missing presets before a user-initiated apply.
4. Test synthetic round trips, failure/rollback and compatibility, then verify
   with a representative workshop backup and installed printer drivers. Do not
   submit hardware jobs as part of migration.
