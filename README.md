# My Printer App-R

App-R is the Windows print-shop desktop app with an Electron interface. Rust handles layout, geometry, Fast Print ID perspective correction, supported PDF operations, and file staging. The full build includes Windows printing, driver preferences, and the existing Illustrator and Office integrations.

## Accounts and subscriptions

The full build uses the same Supabase project as My Printer App. Sign in to App-R with your existing account to use your current grant and tool permissions. App-R starts a separate local session, with its own project history, preferences, and printer profiles.

For a local full build, set `PRINTER_SUPABASE_URL` and `PRINTER_SUPABASE_PUBLISHABLE_KEY` to the existing project’s public connection values using environment variables or an ignored `.env.local`. The SQL in `supabase/migrations` is the original schema history and can be replayed against the local test database with `npm run test:access:database`. The existing Supabase project already serves the subscription system.

## Windows builds

Install project dependencies with `npm ci`. Windows x64 packaging uses the installed Electron runtime, the Rust toolchain, and Visual Studio C++ Build Tools with a Windows SDK. Add the renderer layout target with `rustup target add wasm32-unknown-unknown` and cache the locked Rust dependencies with `cargo fetch --locked --manifest-path rust-engine/Cargo.toml`.

- `npm run dist:win` builds Setup and Portable packages under `release`.
- `npm run dev` opens the isolated development preview. Preview data lives under `tmp/app-r-user-data`.
- `npm run preview:pack` builds the separate offline preview for development and file proofs.
- `npm test` and `npm run test:migration` run the local regression and migration suites.
- `npm run test:rust:layout` builds the WebAssembly layout engine and compares both implementations. `npm run build:rust-layout` enables it in the source preview.
- `npm run test:rust:pdf` verifies lossless compression, merge, split and native generated PDF encoding.
- `npm run test:rust:storage` verifies Rust file staging, project backups and failure recovery.

Full App-R builds check for updates at startup and every six hours. In **Settings → App updates**, choose **Download update**, then **Restart to update** after saving and finishing print jobs. The app downloads the corresponding Setup or Portable file from the private GitHub release and checks its size and SHA-256 digest. Setup runs the Windows installer. Portable replaces the original executable in its writable folder. Development and offline previews skip update checks.

Install GitHub CLI using its Windows installer or Scoop and run `gh auth login` once with a GitHub account that can read this repository. The app invokes the CLI locally. It does not ship a GitHub token. App-R versions through 0.3.8 need a one-time manual upgrade.

After publishing a numbered GitHub release with verified Windows downloads, update `version` and `published_at` on the single row in `public.printer_app_r_release` using its GitHub version and publication time. App clients can read those two fields. Release operators update the row through the database.

In Explorer, choose **Show more options → Fast Print R** to open the App-R print dialog. See the [migration tracker](docs/migration-progress.html) for the Rust conversion status.
