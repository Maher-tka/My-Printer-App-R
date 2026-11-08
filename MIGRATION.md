# My Printer App-R: migration starting point

Status: full Windows build and standalone preview, 9 November 2026. The full build connects to the existing My Printer App Supabase project and uses separate Windows app data, Fast Print settings and Explorer registration. Both builds include the Rust worker for booklet PDF imposition, creep and Cutter batch export preflight. See the [build and subscription setup](README.md) and the [workshop preview guide](docs/APP_R_WORKSHOP_PREVIEW.md).

## Migration tracker

Open `docs/migration-progress.html` in a browser to see the current snapshot. Search, filter, or select a tile for its status and evidence. This is a development tracker and does not start the application or interact with printers.

The source of truth is `migration-tracker.json`. After reviewing work, update its date, the relevant unit's status, note and project-relative evidence paths; add or split units as the scope becomes clearer. Run `npm run migration:progress` to check the manifest and regenerate the offline HTML. The snapshot does not update itself until this command is run. Missing evidence is highlighted, and units marked converted without present evidence do not count. A path existing does not prove correctness: review the actual implementation and relevant comparison tests before marking anything `converted`.

The headline counts equally weighted, explicitly listed units marked converted and verified. It is not a percentage of lines of code, effort, every feature, or overall app readiness; adding units changes the denominator. `prototype` and `in-progress` never count as converted. Retaining Electron or existing TypeScript deliberately does not automatically make a feature a Rust conversion. Real hardware validation remains a separate decision.

## Existing app

The source at `C:\Users\Maher\Documents\My Printer App by Maher Tka` is an Electron, TypeScript and React desktop application, version 0.2.39 in package.json. Its current working tree may contain changes: Git could not inspect it due to access restrictions. Source inspection must remain read-only. This new workspace is separate from that source tree.

The existing code has dedicated tests for printing, printer preferences, booklet imposition, cutter output, shop backup and other features. Preserve behavior through comparison tests and real sample proofs before replacing a module. Speed improvements need measurements; Rust alone does not guarantee them.

## Settings and printer migration

- Printer assignments are stored at `%LOCALAPPDATA%\MaherTka\FastPrint\preferences.json`; assignments refer to saved driver preset IDs and Windows printer names.
- Driver presets are separate JSON files under `%LOCALAPPDATA%\MaherTka\FastPrint\profiles`; their ordering is in `preset-order.json`. The source validates captured driver-specific data against a printer. Moving only preferences would leave missing preset references; even a complete copy may not work with another driver, printer or PC.
- The existing shop backup covers shop data and linked projects. Its inspected schema does not establish that it includes all printer preferences or driver profiles. Do not promise a complete settings transfer based on this backup alone.
- Language and appearance are stored in renderer local storage; jobs and customers have separate local-storage entries. Account sessions and license data are held under Electron's userData and must not be copied as ordinary settings.
- Before implementation, inventory the remaining application settings, file formats, drivers and profiles. Build an explicit, versioned export format with a preview, validation, clear categories, and a way to back up the target settings before import. Never export passwords or access tokens as ordinary settings.
- Treat printer mappings as machine-specific. Let the user map them to installed devices, check compatibility, and explicitly review unavailable presets. Preserve the old files; never automatically apply driver settings or send a print job during migration.
- Test transfer with copies and synthetic data first, then review with the workshop PC and its actual printers. Project and shop-data migration need their own compatibility tests.

## Approach from the earlier conversation

Keep Electron and the existing React/TypeScript interface initially in the separate new project. Introduce a separate Rust Windows process for selected expensive tasks, with a controlled, versioned JSON interface. Preserve existing Fast Print native components, PowerShell, Illustrator/FineCut, licensing, installer and updater behavior until each can be evaluated separately. Consider Tauri only as a later isolated experiment. The earlier recommendation proposed cutter geometry and placement as a first Rust prototype, subject to profiling and correctness checks.

## Proposed stages

1. Establish a separate working copy and isolated identity and data paths; prepare regression fixtures and performance baselines without installation, printing or file association changes.
2. Profile representative workloads, then prototype an appropriate pure cutter geometry or placement task in Rust and compare its results with the current code.
3. Integrate only after validation, behind a feature flag with a TypeScript fallback, cancellation, progress and clear error handling. Avoid unnecessary large Base64 JSON payloads; verify cut-path offsets and production output.
4. Implement and test portable settings export/import in isolation, with a preview and compatibility reporting. Its exact scheduling can be agreed without weakening isolation.
5. Address storage and PDF performance based on measurements. Integrate higher-risk workflows only after their own review and acceptance criteria; compare output files before any user-authorized hardware test.
6. Explore Tauri only in a separate proof of concept if warranted. Plan account access and device limits separately. Do not assume copying settings transfers licenses, account sessions or device authorization.

Continue in small verified stages without repeated permission requests, as Maher requested. No old app files, settings, printers, workshop PC or release channels should be modified during development.

## Current preview verification

The standalone Windows x64 folder built with `npm run preview:pack` and started directly from disk in a clean test copy. The app created its own `app-r-data` profile, reported updates disabled, ran the bundled Rust booklet and Cutter checks, and wrote a nested batch inside `preview-files`. The folder contains the release-mode worker and excludes the legacy Fast Print resources.

An Electron test used a generated booklet to save a project, create a shop backup and restore a matching project copy into a new `restored-shop-*` folder. The test supplied the native dialog selections and exercised the normal writers. The source project was verified byte-for-byte after restore.

The current build, local `npm test`, migration safety checks and Rust creep suite pass. App-R's local suite checks access behavior without database migration files. The inherited database check has its own `npm run test:access:database` command for a source checkout with the database fixtures. The cutter and hardcover suites skip their unavailable external artwork fixtures.

The optional booklet PDF export validates Rust page positions and per-sheet creep shifts against TypeScript before using them. Unavailable or mismatched results fall back to TypeScript. Generated PDFs matched in page dimensions, text order and placement for all three creep modes, LTR and RTL reading order, reordered pages, and inserted blank source pages. This is synthetic output validation. Printing, image exports and customized boards use the existing layout calculations. No speedup is established.

An Electron smoke run in a separate profile verified the App-R window title and dirty marker, disabled printing, the settings restore dialog and undo, and the Arabic dark layout at the minimum window width. It imported a generated 12-page booklet, enabled creep and saved a six-page PDF after both Rust checks matched. The harness supplied the save-dialog selection and exercised the normal export writer inside the preview folder.

Rust and Cargo are available with the stable Windows MSVC toolchain. The worker dependencies are cached, and `npm run test:rust:worker` builds offline and passes 21 Rust tests. A separate process-level check matches eight valid TypeScript fixture cases, rejects three invalid cases, and skips one non-JSON NaN case.

## Earlier development observations

The copied application only permits an explicitly enabled, unpackaged development preview. Its Fast Print code still refers to production paths and Windows registry entries, so production isolation is not complete. The copy excludes private environment files and credentials. An offline dependency installation failed due to a missing cached package; existing dependencies were copied into this workspace instead.

In-progress development isolation routes Electron user and session data to `tmp/app-r-user-data`, forces local test accounts, and blocks app printer IPC and printer scripts. Fast Print commands, project saves, exports, Office conversion, native handoffs and packaging remain disabled. User verified Electron `--version` succeeds in a normal Windows session, though it fails in this execution environment. The explicit preview guard and canonical data-path checks permit a host-side test only; live isolation and the UI remain unverified. Launch via `scripts/start-app-r-preview.ps1` from PowerShell on the user's PC.

The copied Electron binary also exits on `--version` with Windows code -2147483645 (0x80000003), before running application code. This local execution environment therefore cannot currently validate Electron startup; investigate the runtime/environment before retrying application startup. This result does not establish the underlying cause.

On 8 November, a requested `npm run dev` launch built the main and preload bundles and started the renderer server, but Electron exited with code 1 before a window appeared. The startup guard remains enabled. A source audit also found that a preview must protect explicit project-save paths and disable native Illustrator/FineCut handoffs before it can be considered safely isolated. These are separate concerns from the pre-app Electron runtime failure.

The user reported that the preview opened in their normal Windows session; their screenshot showed the old title, which was traced to a copied title constant and changed to identify App-R. The running window and new title have not been independently verified. Preview project saves and exports are limited to the separately configured preview folder; opening a project outside that folder forces Save As to a preview copy. Printing, backup exports/restores, Office conversion and Illustrator/FineCut remain disabled. Synthetic save/export checks pass; junction escape tests were skipped because this environment cannot create a junction. Live save, export, path isolation and other workflows remain unverified. A renderer-only Vite server started in the restricted environment, but loopback access failed and no browser preview was observed.

Packaging, release and Fast Print installation/removal npm commands are disabled in this copy pending isolation. Directly invoking legacy scripts is not safe. Windows driver profiles use current-user DPAPI encryption: preset metadata can be described for transfer, but the actual settings may need recapture on the destination account or PC.

`src/shared/portable-settings.ts` provides a versioned, validated, allowlisted data format and a read-only compatibility preview, including missing or mismatched preset references. A read-only inspection panel is present under Settings > Advanced, but does not restore anything and has not been visually verified. It intentionally excludes encrypted driver blobs and secrets. Tests pass. `rust-engine` contains disconnected geometry and booklet-imposition prototypes, not a complete cutter or booklet implementation. They compile and pass synthetic tests; no application performance improvement has been established.

`scripts/export-portable-settings.ts` is a separate developer utility for exporting legacy Fast Print preferences and preset descriptions to a newly created JSON file without overwriting existing files. Language and theme are supplied explicitly; it does not read or transfer all app settings. It reads but never changes the source files, excludes driver blobs, and requires re-capture of driver settings. It has been tested with synthetic files only and is not yet a packaged workshop feature. A tested restore planner maps only to available printers and clears all old driver preset assignments. No restore is applied yet.

The new `portable-settings-staging` module stores a validated restore proposal and backs up an earlier proposal. It requires its caller to supply the isolated App-R data directory; it is not exposed through the app and does not change any printer or UI setting. Synthetic staging and backup tests pass. Both the original and copied Electron executables returned 0x80000003 for `--version` in this environment, so the result is not explained by the project copy alone.

Baseline checks in the separate copy: TypeScript typecheck, `test:print`, `test:backup` and `test:cutter` passed. The cutter PDF production metadata fixture was skipped because its external sample was unavailable. Printer tests required TEMP and TMP to point to the workspace because the sandbox temporary directory blocked a rename. These are regression checks, not real printer tests or performance measurements. No printer job was sent.

`npm run benchmark:cutter` measures TypeScript nesting of a synthetic 800×600 image rectangle with 20, 80 and 200 copies. On 7 November, five measured runs after warm-up on this PC gave medians of approximately 0.23 ms, 0.39 ms and 0.59 ms respectively. The fixture verifies counts, overlap, bounds and stable geometry fingerprints; 200 copies used two sheets. It excludes rendering, PDF generation, file I/O and real artwork. These very small timings do not establish end-to-end performance or justify a speedup claim; add mixed, offset and real-world cases before selecting an optimization.

## Open decisions

The experimental one-shot debug Rust worker took approximately 22.8 ms median over ten synthetic requests on this PC, including process startup and JSON. A 64-pair batch took approximately 25.8 ms median in a separate synthetic test. The earlier TypeScript nesting fixture is a different workload, so these numbers are not a like-for-like speed comparison and do not prove an application-level improvement. The process startup cost is a reason to assess real workloads before integration.

The isolated worker supports bounded batches of up to 64 rectangle pairs and its 11 offline Cargo tests pass. A separate opt-in bridge prototype tests timeout, cancellation, bounded output, protocol validation and a conservative TypeScript fallback; fake-worker tests and two real-worker smoke cases pass. The bridge processes one pair per process and shadow-checks the result, so it is not an optimization. Neither prototype is integrated into the live app. Sheet identity, transforms, real artwork and end-to-end behavior remain unverified.

Current migration checks cover TypeScript geometry fixtures, booklet page-order and creep fixtures, and synthetic cutter SVG/PDF exports. The disconnected Rust geometry and worker also pass their tests. None of these checks covers physical cutting, Illustrator, live Electron or real artwork. The bridge safeguards still need validation in the application, and batch support is not yet wired to the bridge.

Rust booklet page imposition is a reusable library prototype tested against five shared synthetic page-order fixtures and padded page counts 0–256. It is not connected to the application and does not implement creep, rendering, export or printing. The Rust worker also has an experimental persistent stream mode; tests pass, but it remains disconnected and benchmarks do not demonstrate an app-level speedup.

The initial booklet shadow bridge compared Rust page positions against TypeScript for 0, 4, 8, 16 and 512 padded pages in both directions. The opt-in PDF export now uses the checked positions and creep shifts. The settings inspector reports which printer and option reference missing or mismatched preset descriptions. App preference restore covers language, appearance and optionally performance mode.

The portable format supports an optional low-end, balanced or high-quality performance preset. App-R's export includes its current preset, and the import leaves the destination preset in place unless the operator includes it. See `docs/SETTINGS_MIGRATION_INVENTORY.md` for the broader inventory.

- Review the full shared conversation if further details are needed; the available summary supports the phased Electron plus Rust approach above.
- Confirm the first module and measurable acceptance criteria.
- Complete the settings, preset, project and account inventory before claiming compatibility.
