# My Printer App-R

App-R is the Windows print-shop desktop app with an Electron interface and a Rust worker for booklet PDF layout, creep compensation, and Cutter batch preflight. The full build includes printing, driver preferences, Fast Print, and the existing Illustrator and Office integrations.

## Accounts and subscriptions

The full build uses the same Supabase project as My Printer App. Sign in to App-R with your existing account to use your current grant and tool permissions. App-R starts a separate local session, with its own project history, preferences, and printer profiles.

For a local full build, set `PRINTER_SUPABASE_URL` and `PRINTER_SUPABASE_PUBLISHABLE_KEY` to the existing project’s public connection values using environment variables or an ignored `.env.local`. The SQL in `supabase/migrations` is the original schema history and can be replayed against the local test database with `npm run test:access:database`. The existing Supabase project already serves the subscription system.

## Windows builds

Install project dependencies with `npm ci`. Windows x64 packaging uses the installed Electron runtime, the Rust toolchain, and Visual Studio C++ Build Tools with a Windows SDK. Add the renderer layout target with `rustup target add wasm32-unknown-unknown` and cache the locked Rust dependencies with `cargo fetch --locked --manifest-path rust-engine/Cargo.toml`.

- `npm run dist:win` builds Setup and Portable packages under `release`.
- `npm run preview:pack` builds the separate offline preview for development and file proofs.
- `npm test` and `npm run test:migration` run the local regression and migration suites.
- `npm run test:rust:layout` builds the WebAssembly layout engine and compares both implementations. `npm run build:rust-layout` enables it in the source preview.
- `npm run test:rust:pdf` verifies lossless compression, merge, split and native generated PDF encoding.
- `npm run test:rust:storage` verifies Rust file staging, project backups and failure recovery.

The first App-R distribution uses manual updates. Use the **Fast Print (App-R)** Explorer entry for the App-R installation. See the [migration tracker](docs/migration-progress.html) for the Rust conversion status.
