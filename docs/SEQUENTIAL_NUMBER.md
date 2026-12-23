# Sequential Number

Prepare sequentially numbered tickets, invoices, vouchers, or forms from one PDF page, PNG, or JPEG design.

## Workflow

1. Open **Sequential Number** from Production in the sidebar.
2. Upload the front design. For a multipage PDF, choose the page to repeat.
3. Choose single-sided, a blank reverse page, or a back design. A back design can use another page from the same uploaded PDF. Match the selected long-edge/short-edge setting in the printer dialog.
4. Choose A4, A3, or a custom sheet. The tool shrinks oversized artwork to fit the margins. Use **Ticket size** in **Sheet preview** to resize the whole run, or choose a count per sheet. The count menu shows columns × rows. For independent dimensions, turn off **Lock aspect ratio**, enter width and height in millimeters and press Enter. The front and back stretch to the chosen size without padding. Numbers retain their proportions. The slider and grid choices use your custom ratio. Turn the lock back on to restore the front design’s proportions.
5. Set start number, quantity, increment, minimum digits, and optional prefix/suffix.
6. Leave **Cut & stack** selected for consecutive numbers in the same position on successive sheets. The preview shows the top-left number on this sheet and the next. Choose **Across each sheet** to number along rows instead.
7. Open **Place numbers** and click the design to position the first number. Choose **Add stub number** for a matching second number. It starts vertically on the opposite side of the ticket. Move it to either side, use **Rotate 90°** to change direction, or select **Remove position** to return to a single number. Every number position on a ticket prints the same serial.
8. Inspect the front/back sheet preview and export the PDF. Save an editable project to reuse the artwork and settings later.

## Placing the artwork

The grid starts centered. Drag the front sheet grid or focus it and use the arrow keys to move every ticket together inside the margins. Hold Shift for 1 mm steps. If the grid fills an axis, reduce the item size to make room. **Center** resets the placement. Resizing recenters the grid and keeps each number in the same relative location on the design. Proportional scaling also adjusts font sizes within the 4–200 pt range. Changing only one dimension keeps the same font size. All sheets use the same placement, including the last partial sheet. The back follows the selected duplex flip.

Numbers and fixed text print directly over the design by default. Click the exact spot in **Place numbers**, then drag or use the arrow keys to adjust. Enable **Background box** on a selected label to print a solid rectangle behind it. Choose the box color and padding in millimeters. The box follows the label when moved or rotated and stays within the ticket edges. The blue selection outline only appears in the editor.

Use the minus and plus buttons on either canvas to zoom out or in. The percentage menu ranges from 25% to 800%. **Fit view** restores the fitted view. Zoom never changes print dimensions.

The app estimates the original image size at 300 DPI and reads the visible page size for PDFs. If an oversized design can fit more tickets with up to 5% extra reduction from the maximum printable width, the automatic fit uses that layout. For example, a 2480 × 1181 px ticket fits three times on A4 with 10 mm margins and 4 mm gaps. Choosing four per sheet gives a roughly 139.12 × 66.25 mm ticket.

## Cut & stack example

With four positions per sheet and ten items, there are three physical sheets:

| Front sheet | Top left | Top right | Bottom left | Bottom right |
| ----------- | -------- | --------- | ----------- | ------------ |
| 1           | 1        | 4         | 7           | 10           |
| 2           | 2        | 5         | 8           | blank        |
| 3           | 3        | 6         | 9           | blank        |

Keep physical sheets in ascending order with sheet 1 on top. Cut them together, then collect the top-left pile, top-right pile, bottom-left pile, and bottom-right pile. Ignore unprinted slots. The combined tickets run from 1 through 10.

Back pages never consume a number. With duplex output, PDF pages 1/2 are physical sheet 1 front/back, pages 3/4 are sheet 2 front/back, and pages 5/6 are sheet 3 front/back. Therefore ticket 2 is on PDF page 3. Back positions are paired for the chosen flip edge. A blank-back setting writes a genuinely blank reverse page.

## Printing and limits

Print at actual size (100%) using the matching duplex setting. Printer feed order and alignment vary; check one sheet before printing the full quantity. Keep the physical stack in the order described above.

PDF artwork stays vector where possible. PDF input is limited to 30 MB. The app normalizes JPEG orientation and reduces large decodable rasters as needed for a stored image of at most 40 megapixels, 16,384 pixels per side and 30 MB. Image decoding depends on available memory. Cutting marks stay in margins and gutters. Preflight flags labels extending beyond the ticket. Prefixes and suffixes support printable Latin characters. Up to 20 positions, 100,000 items and 5,000 PDF pages are supported, subject to the total number-impression limit. Split larger runs into separate jobs with the appropriate next starting number.

Editable projects use `.myprinter-sequential.json` and participate in recent projects, autosave, and backup. The tool uses the existing subscription rules and is available in Developer Test Mode.

## Verified

- Layout tests: sheet order, stack order, partially filled sheets, custom/A4/A3 dimensions, starting values, increments, padding, and portrait/landscape duplex placement.
- PDF tests: page counts, blank backs, repeated labels, cropped/rotated vector artwork, image reuse, cancellation, and invalid output rejection.
- Project tests: memory/disk round trips and invalid payload rejection.
- Browser: real two-page PDF import, back page selection, multiple positions, physical sheet navigation, successful PDF download, and compact-window overflow check.
- Browser-exported 23-item duplex sample: six pages; ticket 0001 appears on page 1 and ticket 0002 on page 3, both repeated on the stub.
- Production build and full regression suite pass. Physical printer testing remains user-dependent.

## Moving numbers and fixed text

Drag a number or fixed label in the design editor. Hold Shift to constrain movement to one axis. Arrow keys nudge by 0.1 mm; Shift+arrow nudges by 1 mm. X/Y fields provide exact coordinates. Snapping to a 1 mm grid is optional and off by default; zoom goes up to 300%. Escape cancels a drag. Ctrl+Z undoes placement changes and Ctrl+Shift+Z redoes them while the design editor is focused.

Use **Add fixed text** for an independent label repeated unchanged on each ticket. It has its own position, font size, color and alignment and is saved with the project. The current PDF font supports the fixed-text input's documented printable English characters. Text before/after the sequence can also be entered using the fixed prefix and suffix fields. On backs, these labels follow the existing back-numbering switch.

Enter **0000133** in Start number, or set Start to **133** and Digits to **7**, to produce 0000133, 0000134, etc. Padding is a minimum width; longer numbers are never truncated.

## Gutter cutting lines

Enable **Cutting lines on first page only (0.25 pt)** in **Advanced → Cutting marks** and choose **Cutting-line color**. Lines run through the centers of the gaps between occupied ticket rows and columns on the first PDF page only. The first sheet preview shows these lines. A gap of at least 0.1 mm keeps the stroke off the tickets. Corner crop marks remain a separate option. Blank back pages stay blank. A single ticket has no between-ticket lines.
