# Cutter step workflow

Use **Expand canvas** in artwork editing or Production Layout to work with the canvas and its tools across the screen. Press **Escape** or click **Restore workspace** to return to the settings and artwork library at their usual sizes. Expansion changes only the view; it preserves artwork dimensions and the production layout.

The workflow starts with four tabs:

1. Prepare artwork: select a sticker, draw a rectangle/oval/path to mask unwanted parts, and apply/release clipping. Switch the preparation subpanel to Background to remove a selected solid edge-connected color or add a solid color behind transparency. The canvas uses a checkerboard for transparency. Background editing is local, supports images up to 16 megapixels subject to the app memory budget, and is not AI subject segmentation. PDF/SVG previews become PNG at preview resolution when edited; this is disclosed in the panel.
2. Cut lines: create a contour around the mask/artwork, or draw and use a custom shape. Layers, properties and alignment remain available for editing.
3. Quantities: choose Copies or By metre for each sticker. Metre orders specify the vertical roll length; for example, 0.5 m fills a 50 cm production section across the usable roll width, reserving cutter margins and copy spacing. The app calculates the copies that fit and keeps that production length fixed. Current production sections support 0.5–1.4 m. Enter or leaving an input commits it. The same controls remain available in the layout's artwork library.
4. Layout & export. Open **Checks** to review blockers and warnings. **Show on sheet** selects affected copies on their layout, and **Edit cut line** opens the relevant design. **Fix placements** looks for nearby free space for affected unlocked copies while preserving locked pieces and sheet assignments. Use **Undo Arrange** to restore the previous arrangement. Use the header to export the displayed layout, or open **Export** for the preset, all-sheet PDF, SVG, EPS and job-folder actions. Print production PDFs at 100% or Actual Size. A metre order keeps its requested vertical section length in the PDF.

The offline preview's **Export PDF proof** action saves a layered PDF for checking artwork, registration marks and cut contours. The full build's Print + Cut preset uses **Export Illustrator PDF** for the native output.

**Export Mimaki Job Folder** is available in the main Export settings. The folder contains the print PDF, layered PDF, separate cut files and CG-130AR manifest for the reviewed job.

The artwork/sticker library stays visible on the left in all four steps of the normal workspace. Clicking a sticker selects it without changing the current step. Each design retains its own artwork, mask, contours and quantity. Background edits create a separate PNG source for the edited piece, so another sticker sharing its former source is unchanged; old sources remain available for editor undo.

Verification: cutter suite, background algorithm tests, independent artwork-source/geometry tests, TypeScript checks, and a 1366 x 768 browser walkthrough using two artworks, separate cut contours and quantities 7 and 3.
