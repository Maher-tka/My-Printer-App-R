# Project and recovery compatibility inventory

This is a source-code audit of the separate App-R working copy. It is not evidence that real workshop files have been tested or that the Rust version can open them. No customer data or existing project files were inspected.

## Project files

Project files are JSON envelopes with schema `com.maher-tka.my-printer-app.project`, version `1`, metadata and a tool-specific `payload`. The native project-open code accepts these filename endings, plus the legacy `.mpjob` ending. See `src/main/project-persistence.ts` and `src/renderer/src/types/projects.ts`.

| Tool | Current filename ending | Payload examples to preserve |
| --- | --- | --- |
| Booklet Montage | `.myprinter-booklet.json` | Sheet settings and board state, sources, page order; source bytes are encoded as Base64. |
| Cutter Montage | `.myprinter-cutter.json` | Sheet, source artwork, pieces, placed pieces, layers and export settings; source bytes are Base64, and preview URLs are rebuilt on load. |
| Hardcover Cover | `.myprinter-hardcover.json` | Setup, content, template, students, export and job fields. Serialization explicitly removes source PDF bytes and thumbnail previews; whether a given source-PDF workflow can be fully restored without reimport needs an actual fixture check. |
| Sequential Number | `.myprinter-sequential.json` | Numbering configuration, positions and optional front/back artwork. Shared validation checks geometry, ranges and artwork data. |

The normal open path rejects unknown extensions, invalid JSON, unsupported schema/version and malformed tool-specific structures. Native and renderer validation differ in depth; most tool payloads receive structural validation rather than complete production-semantic validation. Sequential-number payload validation is more detailed. These checks do not by themselves prove artwork, geometry or print output are equivalent. See `src/renderer/src/projects/projectFiles.ts`, `src/renderer/src/projects/projectValidation.ts`, and `src/shared/sequential-validation.ts`.

There is a migration registry in `src/renderer/src/projects/projectMigration.ts`, currently targeting version 1; source search found no callers or registered migrations. The native open validator currently requires version 1 before passing a file to the renderer. Future format changes need an end-to-end migration design rather than assuming the registry alone handles them.

## Saving, recovery and shop backups

- Project saves use `writeJsonAtomically`: serialize first, write and flush a temporary file, optionally retain the prior file as `.bak`, then rename. After a successful project save, recent-project indexing and removal of that project's autosaves are attempted. Recent-project index failures do not invalidate a successful save. See `src/main/project-persistence.ts` and `src/main/atomic-json.ts`.
- The recent-project index is stored under Electron `userData` as `recent-projects.json`, with a maximum of 20 entries. It records file paths and metadata; paths may not exist on a different PC.
- Recovery files under `userData/autosaves` use `.myprinter-autosave.json` and contain `{ autosave, project }`, with a separate `.meta.json` summary. Listing currently prunes all but the three newest autosaves globally, so migration discovery must copy/review recovery data without invoking pruning on the original app's directory. Discard is restricted to the autosave folder by the current handler. See `src/main/release-runtime.ts`.
- Shop backup schema is `com.maher-tka.my-printer-app.shop-backup`, version `1`, with sanitized jobs, customers, export history and up to 20 linked/recent project envelopes. It is not a comprehensive copy of every project on disk. The validator caps restore files at 512 MiB and caps jobs/customers at 1,000 each. Selected unreadable or invalid project entries can be omitted when building a backup. Inspect the reported project count and keep original project files independently. See `src/shared/shop-backup-validation.ts` and `src/main/release-runtime.ts`.
- Shop restore asks for a destination folder, finds available names, creates project copies, remaps restored job paths, merges recent/export lists and attempts rollback on failures. It does not prove all original references have been transferred. Its available-name check and subsequent write are separate operations; concurrent filename collisions deserve a dedicated test before relying on non-overwrite guarantees. Job/customer lists are applied separately by the renderer. See `src/shared/shop-backup-restore.ts` and `src/renderer/src/backup/shopBackup.ts`.

## Migration gaps and planned checks

1. Before any migration, preserve original project files and recovery folders; use separate synthetic fixtures and a separate App-R data folder. Do not run the old autosave listing against the original directory merely to inspect it, because listing can prune files.
2. Create representative old-app files for each tool, including legacy `.mpjob`, large/multi-page sources, masks/cutlines, mixed page order, Arabic/RTL, hardcover source PDFs, and sequential front/back artwork. Open in App-R, compare metadata, dimensions, artwork and previews, save to a new path, reopen, and compare output proofs. Verify old files remain unchanged. Include unsupported/newer versions and malformed Base64/geometry.
3. Compare crash recovery and manual/automatic backup restore with controlled failures, missing linked files, naming collisions and rollback. Confirm backup project coverage explicitly and validate no existing destination file is overwritten under concurrent activity.
4. Measure memory, runtime and file sizes for realistic large projects. Existing booklet, cutter and sequential payloads may contain Base64 data; do not promise lower memory usage or complete portability until measured.
5. Check bounds on project/recovery input sizes and deeper payload validation, metadata sidecars, migration-version handling and path portability. The inspected normal project open reads a file before validation and has no explicit size bound in that path. Avoid claiming these areas are fully hardened or cross-version compatible.

## Checks performed

`npm run test:projects` passed in the separate workspace with TEMP/TMP directed to a workspace test folder. Its synthetic tests report booklet, cutter, hardcover and sequential round trips, atomic save, recovery writer failure handling, and file-drop validation. These tests did not start the Electron UI, access real workshop files or verify hardware output.
