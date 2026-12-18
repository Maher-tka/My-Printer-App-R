import type { WorkspaceRoute } from '@/lib/workspaces'

// Miniatures illustrate the output of each workspace. The paper stays light in either theme.
const paper = 'var(--ui-print-paper)'
const teal = 'var(--ui-print-teal)'
const mint = 'var(--ui-print-mint)'
const blue = 'var(--ui-print-blue)'
const lilac = 'var(--ui-print-lilac)'
const amber = 'var(--ui-print-amber)'
const red = 'var(--ui-print-red)'

function Artwork({ route }: { route: WorkspaceRoute }): JSX.Element {
  switch (route) {
    case 'montage':
      return (
        <g transform="rotate(-8 44 32)">
          <rect x="21" y="7" width="46" height="54" rx="3" fill={mint} />
          <rect x="21" y="4" width="46" height="54" rx="3" fill={paper} />
          <path d="M24 11h40M24 52h40M28 7v48M60 7v48" stroke={teal} opacity=".6" />
          <path d="M29 12h17v22H29z" fill={lilac} />
          <circle cx="40" cy="19" r="4" fill={amber} />
          <path d="M29 34v-8l5-5 12 13" fill={blue} />
          <path d="M48 12h11v10H48z" fill={mint} />
          <path d="M48 24h11v10H48z" fill={teal} />
          <path d="M29 36h13v15H29z" fill={amber} />
          <path d="M44 36h15v15H44z" fill={mint} />
          <circle cx="51.5" cy="43.5" r="5" fill={teal} />
        </g>
      )
    case 'roller-montage':
      return (
        <g transform="rotate(-8 44 32)">
          <rect x="18" y="6" width="56" height="19" rx="9.5" fill={mint} />
          <path
            d="M18 15a9 9 0 0 1 9-9h38a9 9 0 0 0-9 9v9c0 10 2 21-7 30H9c10-11 9-17 9-39Z"
            fill={paper}
          />
          <path d="M19 19h37v-5H19Z" fill={mint} opacity=".65" />
          <ellipse cx="65" cy="15.5" rx="6.5" ry="9.5" fill={mint} />
          <ellipse cx="65" cy="15.5" rx="3.5" ry="5.5" fill={teal} />
          <path d="M22 23h30v4H22zM22 30h14v3H22z" fill={teal} />
          <circle cx="45" cy="38" r="6" fill={amber} />
          <path d="m18 50 11-15 12 15" fill={blue} />
          <path d="m32 50 11-10 7 10" fill={mint} />
        </g>
      )
    case 'card-montage':
      return (
        <>
          <g transform="rotate(-15 38 26)">
            <rect x="10" y="8" width="55" height="32" rx="3" fill={lilac} />
            <path d="M15 15h24M15 20h15" stroke={blue} strokeWidth="2.5" />
          </g>
          <g transform="rotate(9 51 40)">
            <rect x="22" y="22" width="56" height="34" rx="3" fill={mint} />
            <rect x="22" y="20" width="56" height="33" rx="3" fill={paper} />
            <circle cx="35" cy="36" r="8" fill={teal} />
            <path d="m35 28 8 8h-8z" fill={amber} />
            <path d="M48 32h21M48 37h15M48 42h11" stroke={teal} strokeWidth="2.5" />
          </g>
        </>
      )
    case 'booklet-montage':
      return (
        <>
          <path d="M6 14q19-5 38 2 19-7 38-2v41q-19-4-38 3-19-7-38-3Z" fill={lilac} />
          <path d="M10 10q17-6 34 2 16-8 34-2v41q-18-5-34 3-17-8-34-3Z" fill={paper} />
          <path d="M44 12q-5-3-10-3v41l10 4Z" fill={mint} opacity=".65" />
          <path d="M44 12v42" stroke={mint} strokeWidth="2" />
          <path d="M15 16q10-3 20 0v18q-10-3-20 0Z" fill={blue} />
          <circle cx="26" cy="23" r="5.5" fill={amber} />
          <path
            d="M15 40q10-3 20 0M15 45q8-2 14 0M51 19q10-4 21-2M51 25q10-4 21-2M51 31q8-3 14-2"
            fill="none"
            stroke={teal}
            strokeWidth="2.5"
          />
          <path d="M51 37q10-4 21-2v9q-10-2-21 2Z" fill={mint} />
        </>
      )
    case 'hardcover-cover':
      return (
        <g transform="rotate(10 44 31)">
          <rect x="22" y="7" width="43" height="54" rx="4" fill={blue} />
          <rect x="24" y="8" width="40" height="50" rx="3" fill={paper} />
          <path d="M27 3h39v50H27a5 5 0 0 0-5 5V8a5 5 0 0 1 5-5" fill={lilac} />
          <path d="M27 3h4v50h-4a5 5 0 0 0-5 5V8a5 5 0 0 1 5-5" fill={blue} />
          <path d="M38 13h21M40 18h17" stroke={blue} strokeWidth="2.5" />
          <path d="M38 47V36a10 10 0 0 1 20 0v11" fill={blue} />
          <circle cx="48" cy="36" r="6" fill={amber} />
          <path d="M52 55v7l3-2 3 2v-7" fill={red} />
        </g>
      )
    case 'cutter-montage':
      return (
        <g transform="rotate(-10 44 32)">
          <path
            d="M45 10C54-1 68 8 65 20c15 1 17 18 4 23 3 13-12 20-21 12-8 11-24 6-24-7C8 49 5 31 17 25 9 12 27 2 35 13Z"
            fill={paper}
          />
          <path
            d="M43 14c9-11 21-3 17 10 15-1 16 12 3 16 5 12-8 18-16 9-8 11-20 6-18-6-15 1-17-12-5-16-9-12 5-18 12-10Z"
            fill={amber}
          />
          <circle cx="44" cy="32" r="12" fill={red} />
          <path
            d="M41 28v3M48 28v3M40 35q4 5 9 0"
            stroke={paper}
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="m66 10 4-5m1 10 6-2M15 51l-6 3"
            stroke={mint}
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
      )
    case 'sequential-number':
      return (
        <g transform="rotate(-9 44 32)">
          <rect x="18" y="10" width="59" height="33" rx="4" fill={amber} />
          <path
            d="M14 20h54q4 0 4 4v8a5 5 0 0 0 0 10v8q0 4-4 4H14q-4 0-4-4v-8a5 5 0 0 0 0-10v-8q0-4 4-4"
            fill={paper}
          />
          <path d="M56 21v32" stroke={teal} strokeDasharray="3 2" />
          <path d="M61 27v19m3-19v19m3-19v19" stroke={teal} strokeWidth="1.5" />
          <path d="M21 27h28" stroke={red} strokeWidth="3" />
          <text x="20" y="47" fontSize="17" fontWeight="bold" fill={teal}>
            001
          </text>
        </g>
      )
    case 'pdf-tools':
      return (
        <g transform="rotate(7 44 32)">
          <rect x="19" y="10" width="42" height="50" rx="4" fill={lilac} />
          <path d="M29 4h23l14 14v33q0 4-4 4H29q-4 0-4-4V8q0-4 4-4" fill={paper} />
          <path d="M52 4v11q0 3 3 3h11" fill={mint} />
          <path d="M32 16h13M32 22h20" stroke={teal} strokeWidth="2.5" />
          <rect x="14" y="28" width="45" height="21" rx="4" fill={red} />
          <text x="21" y="43.5" fontSize="15" fontWeight="bold" fill={paper}>
            PDF
          </text>
        </g>
      )
  }
}

export function ToolIllustration({ route }: { route: WorkspaceRoute }): JSX.Element {
  return (
    <svg viewBox="0 0 88 64" aria-hidden="true" className="dashboard-illustration">
      <Artwork route={route} />
    </svg>
  )
}
