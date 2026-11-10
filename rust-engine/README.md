# App-R Rust engine

The Windows build bundles a Rust worker and a WebAssembly module. The worker handles booklet imposition and creep, Cutter batch preflight, supported PDF operations, generated PDF encoding, and staged file writes. The WebAssembly module supplies layout and contour operations to the renderer and corrects the perspective of Fast Print ID photos.

Electron and the Windows helpers coordinate the interface, printer drivers, file destinations, and vendor integrations. Existing TypeScript implementations remain available for operations the Rust engine cannot handle.

Run these checks from the project root.

- `npm run test:rust:worker` builds the worker offline and checks its process protocol.
- `npm run test:rust:layout` builds WebAssembly and compares layout, contour, and ID pixel results with TypeScript.
- `npm run test:rust:pdf` checks native PDF operations and generated output.
- `npm run test:rust:storage` checks file staging, replacement, and recovery.
- `npm run test:rust:creep` and `npm run test:rust:cutter` compare the worker with the existing production geometry.

The worker uses bounded, versioned JSON requests. Invalid geometry returns an error rather than a safe overlap result. Renderer calls use isolated WebAssembly memory, and Fast Print sends crop pixels to that local module without an external service.
