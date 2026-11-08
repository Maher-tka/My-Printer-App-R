# App-R workshop preview

App-R is a standalone preview. Printing, printer driver changes, Fast Print and native handoffs are disabled in this build.

## Run the standalone preview

Open `My Printer App-R Development.exe` inside the complete `win-unpacked` folder. Use a writable location. The preview creates `app-r-data` beside the executable, with project saves, exports and restored project copies under `app-r-data\preview-files`. Keep the whole folder together when moving the preview. This build starts offline and includes its own Rust worker.

To build another copy from the source workspace, run `npm.cmd run preview:pack` on Windows x64 with the project's Electron and Rust dependencies available. The script prints the executable path under `release`. The result is an unsigned application folder with manual updates.

## Before the workshop

- Keep the original app and its folder unchanged. Use a separate copy of the App-R project on the test PC.
- Have Node.js and npm available on that PC. The project dependencies must already be installed there, or install them from the App-R project folder using `npm ci` (requires access to the npm packages). Rust is needed to rebuild and test the optional Rust worker; the normal interface preview does not require it to be enabled.
- Bring copies of a small PDF with identifiable page numbers, a multi-page Arabic/RTL PDF, and a few images. Keep the original artwork as the reference.
- If you want to test preference transfer, export app preferences from App-R and copy the resulting JSON file to the test PC. This transfers language, appearance and optionally the performance mode; it does not transfer working printer driver settings.

## Start from source

Open PowerShell in the separate App-R project folder and run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\check-workshop-preview.ps1
```

This checks for required commands and files; it does not prove that the application will launch. If it passes, run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-app-r-preview.ps1
```

Keep the PowerShell window open while testing. App-R stores development data under `tmp\app-r-user-data` inside its project folder. Project saves and exports are limited to its `tmp\app-r-user-data\preview-files` folder. A different project copy has its own separate data.

To try the Rust path for standard booklet PDF exports, build the worker and launch with the optional switch.

```powershell
npm.cmd run test:rust:worker
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-app-r-preview.ps1 -RustBookletExport
```

App-R compares Rust page order and creep shifts against TypeScript. It uses TypeScript if the worker is unavailable or reports a different result. DevTools opens automatically only when `APP_R_OPEN_DEVTOOLS` is set to `1` before launch.

## Test without printing

1. Open **Booklet Montage**, import the numbered PDF, and inspect sheet order in LTR and RTL. Try a blank page and a small creep value; compare the visible order with the source.
2. Export a PDF to the App-R preview folder. Open that exported PDF separately and check page order, page size and placement. Compare it against an export from the original app using copies of the same source. Do not assume colours or driver output match from an on-screen comparison.
3. Test the other tools with small copied artwork. Check that dimensions, previews, save and reopen work. Record which tool, file and steps cause an error.
4. Under **Settings → Advanced → Transfer app preferences**, review an exported App-R preferences JSON and restore it. The local performance mode stays unchanged unless you include the mode from the file. Try **Undo last preference import** to restore the previous app preferences.
5. Restart the preview and check that the App-R preferences and saved project persist.
6. In **Settings → Advanced → Backup & restore**, save a shop backup, then restore it in a separate preview copy. Linked projects are restored into a fresh folder under that copy's `preview-files` directory. Use sample records for this check because restoring replaces the destination's job and customer lists.

The preview disables **Print** and highlights **Export PDF** where it is available. Printer presets and physical print, cutline and colour checks are separate workshop validation stages.
