# My Printer App-R 0.3.1

This private Windows prerelease includes the verified local conversion work. Existing subscribers can sign in with their current My Printer App accounts.

- Rust handles Cutter placement, overlap checks, contour tracing and round offsets, plus the layout calculations for Booklet, Card Montage, Hardcover and Sequential Number.
- PDF Tools uses Rust for eligible merge, split and lossless compression. Production tools use the native PDF writer for supported generated files. Regression proofs preserve fractional page dimensions, vector content and layer references.
- Rust stages project and export files for atomic saves. Project backups and restore preserve the existing file format.
- Cutter Checks can locate affected copies and repair unlocked placements, with undo. The main Export settings include the verified offline CG-130AR job-folder export.
- Settings can transfer reviewed printer assignments and link compatible presets already captured on the destination PC.

The Setup and Portable packages are unsigned and use manual updates. The migration tracker records 18 of 22 verified units. Fast Print on the production devices, Mimaki/FineCut, workshop performance and physical output checks remain pending.
