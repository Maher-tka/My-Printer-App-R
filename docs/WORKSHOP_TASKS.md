# Workshop tasks

## Start a book

1. Copy the customer's documents into their own folder. Keep the originals until delivery.
2. In the installed Windows app, right-click that folder and choose **Book**. If Windows groups the classic commands under **Show more options**, look there. From the dashboard you can also choose **New task → Books → Choose book folder**.
3. Enter the customer name, phone, book type, copies, priority and any notes. For a printed back, select **Back cover artwork** or **Résumé on back**.
4. Check the folder name preview. For example, “Samia - 3 copies - 22 111 222” uses the name, quantity and phone. Turn off **Rename folder after saving** to leave its name alone.
5. Save the task. Use **Open folder** in its details to return to the documents. **Add files** copies selected files immediately, even if you later cancel the form. Existing names are skipped.

The installer registers the Book action. Development and portable builds can use the in-app picker. A folder link stays local to the Windows user who chose it.

### When a folder is busy

The app saves the order and original location before it attempts a rename. Close open files and keep App-R running. Pending renames retry every 15 seconds, including after an app restart. If the name is taken, the app leaves both folders alone. Edit the details or turn off renaming. If the folder has been replaced or moved, use **Change folder** to select the correct one again. The app does not force programs to close or write a note into the document folder.

## Prepare the cover

Open the order on Home and choose **Save and open Hardcover**, or use **Link a book task** under **Source PDF**. The linked notes and back instructions appear above the preview. Use **Add back cover** for a separate PDF. Check the selected page in the preview. The reminder cannot verify the content of the artwork.

Under **Book Measurements**, enter interior pages manually for Word or mixed files. **Count interior PDFs** totals one selection of PDFs as one continuous book. A multipage source PDF also provides a starting count. Include printed blanks and exclude cover pages. If chapters start on fresh sheets, include the additional blank sides.

Select single- or double-sided printing. The calculator starts with 80 g/m², 10 mm per 100 sheets and a 4 mm binding allowance. Under **Paper and binding**, enter the actual thickness of 100 sheets, then adjust the allowance using a bound sample. **Use estimate** applies the width to the layout. You can always enter a measured width. Save the production preset to reuse the paper settings.

## Track work and payment

**View all tasks** opens a searchable list. Orders run from overdue to flexible. Today and Tomorrow become calendar deadlines. Printed work stays active until delivered or canceled. Completed jobs remain in Shop Jobs. Softcover is an order type only.

Use the sliders icon **Book prices** to set defaults for this PC. A new hardcover starts at 12 DT plus 0.200 DT per interior page, multiplied by copies. A softcover starts with a zero cover charge that you can edit. Page charges use printed pages, while the spine uses physical sheets. Type the deposit in **Amount paid** or choose **Paid in full**. The table shows the total and payment status. Open a row for the breakdown and balance.

## Connect the shop PCs

1. Use a dedicated, private Windows shared folder. Give each shop PC read and write access. Keep customer artwork folders separate from this folder.
2. On each PC, open **Share tasks → Choose shared folder** and select the same location. Pick **All PCs** for the combined view or **This PC** for local work.
3. Test with a sample job. Use Refresh in the task window or wait 30 seconds. Check the computer names and last update times under **Share tasks**.

Each installation writes one readable task file with active orders, contact details, notes, back instructions, deadlines and payment information. Anyone with folder access can read this data. Documents and local project paths stay on the original PC. Edit an order there. Enter each order once.

When a PC is offline its last published list can remain visible. Check timestamps before relying on totals. New local changes are retried on reconnection. **Disconnect** withdraws only this PC's published list when the share is accessible. Local orders are retained. The shared list does not replace a backup.
