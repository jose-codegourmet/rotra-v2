import type { ReactNode } from 'react'

type IconDef = {
  /** Default width and height in px, as the prototype draws it */
  size: number
  strokeWidth: number
  /** Filled glyphs (play, pause) instead of strokes */
  filled?: boolean
  body: ReactNode
}

// Copied from the prototypes' icon sets (`const I = { … }` in each apps/mockup/*.html). Nav icons
// (`nav-*`) are the 20 px rail and dock icons; the rest are inline 13–18 px icons.
export const ICONS = {
  versus: { size: 16, strokeWidth: 2.2, body: <path d="M5 5l6 7-6 7M19 5l-6 7 6 7" /> },
  plus: { size: 20, strokeWidth: 2, body: <path d="M12 5v14M5 12h14" /> },
  'nav-pin': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
        <circle cx="12" cy="9.5" r="2.5" />
      </>
    ),
  },
  menu: { size: 20, strokeWidth: 2, body: <path d="M4 7h16M4 12h16M4 17h16" /> },
  'nav-home': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <path d="M3 11l9-7 9 7" />
        <path d="M5 10v10h14V10" />
      </>
    ),
  },
  'nav-users': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" />
        <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.6.8 2.6 2.6 3 5.2" />
      </>
    ),
  },
  'nav-trophy': {
    size: 20,
    strokeWidth: 2,
    body: (
      <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3" />
    ),
  },
  'nav-box': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z" />
        <path d="M3 7.5 12 12l9-4.5M12 12v9" />
      </>
    ),
  },
  'nav-gear': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
      </>
    ),
  },
  'nav-card': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <rect x="3" y="5.5" width="18" height="13" rx="2" />
        <path d="M3 10h18M7 15h4" />
      </>
    ),
  },
  'nav-device': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <rect x="7" y="2.5" width="10" height="19" rx="2" />
        <path d="M11 18.5h2" />
      </>
    ),
  },
  'nav-book': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" />
        <path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20M8 7h8M8 11h5" />
      </>
    ),
  },
  'nav-logout': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <path d="M16 17l5-5-5-5M21 12H9" />
      </>
    ),
  },
  'nav-live': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7" />
      </>
    ),
  },
  'nav-club': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <path d="M4 21V8l8-5 8 5v13" />
        <path d="M9 21v-6h6v6" />
      </>
    ),
  },
  'nav-players': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
        <path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6" />
      </>
    ),
  },
  'nav-contact': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m3 7 9 6 9-6" />
      </>
    ),
  },
  'nav-name': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <path d="M4 20h4L19 9l-4-4L4 16v4z" />
        <path d="m13.5 6.5 4 4" />
      </>
    ),
  },
  'nav-rank': { size: 20, strokeWidth: 2, body: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /> },
  'nav-flag': { size: 20, strokeWidth: 2, body: <path d="M5 21V4M5 4h11l-2 4 2 4H5" /> },
  'nav-face': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M9 10h.01M15 10h.01" />
        <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0" />
      </>
    ),
  },
  'nav-banner': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="M3 13l5-4 4 3 4-5 5 6" />
      </>
    ),
  },
  'nav-out': {
    size: 20,
    strokeWidth: 2,
    body: <path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3" />,
  },
  clock: {
    size: 14,
    strokeWidth: 2.2,
    body: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
  },
  // The status pill icons (ST_ICO in rotra-queue.html): 13 px, stroke 2.2. `clock` and `moon` above
  // match ST_ICO's ready and away glyphs; `list` is a different glyph, so the queue one is its own.
  hourglass: {
    size: 13,
    strokeWidth: 2.2,
    body: <path d="M6 3h12M6 21h12M7 3v3a5 5 0 0 0 10 0V3M7 21v-3a5 5 0 0 1 10 0v3" />,
  },
  'status-queue': {
    size: 13,
    strokeWidth: 2.2,
    body: (
      <>
        <path d="M10 6h11M10 12h11M10 18h11" />
        <circle cx="4.5" cy="6" r="1.5" />
        <circle cx="4.5" cy="12" r="1.5" />
        <circle cx="4.5" cy="18" r="1.5" />
      </>
    ),
  },
  shuttlecock: {
    size: 13,
    strokeWidth: 2.2,
    body: (
      <>
        <circle cx="12" cy="18.5" r="3" />
        <path d="M9.6 16.8 6 3h12l-3.6 13.8M10.4 3l.9 12.6M13.6 3l-.9 12.6" />
      </>
    ),
  },
  sun: {
    size: 16,
    strokeWidth: 2.2,
    body: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </>
    ),
  },
  moon: {
    size: 16,
    strokeWidth: 2.2,
    body: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
  },
  lock: {
    size: 13,
    strokeWidth: 2.2,
    body: (
      <>
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </>
    ),
  },
  shield: {
    size: 16,
    strokeWidth: 2.2,
    body: <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />,
  },
  alert: {
    size: 16,
    strokeWidth: 2.2,
    body: (
      <>
        <path d="M12 3 2 21h20L12 3z" />
        <path d="M12 10v5M12 18h.01" />
      </>
    ),
  },
  info: {
    size: 16,
    strokeWidth: 2.2,
    body: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 8h.01" />
      </>
    ),
  },
  check: { size: 16, strokeWidth: 2.6, body: <path d="m5 12 4 4 10-10" /> },
  eye: {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
  },
  // The Playing match's "Change NAME?" choices (SHEETS.playerAction): Substitute (swap arrows) and
  // Replace (a circular arrow with a check).
  substitute: {
    size: 34,
    strokeWidth: 2.2,
    body: (
      <>
        <path d="M7 4 3 8l4 4" />
        <path d="M3 8h13a4 4 0 0 1 4 4" />
        <path d="m17 20 4-4-4-4" />
        <path d="M21 16H8a4 4 0 0 1-4-4" />
      </>
    ),
  },
  replace: {
    size: 34,
    strokeWidth: 2.2,
    body: (
      <>
        <path d="M3 12a9 9 0 1 0 3-6.7" />
        <path d="M3 4v5h5" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
  },
  up: { size: 16, strokeWidth: 2.4, body: <path d="m6 15 6-6 6 6" /> },
  down: { size: 16, strokeWidth: 2.4, body: <path d="m6 9 6 6 6-6" /> },
  x: { size: 18, strokeWidth: 2.4, body: <path d="M6 6l12 12M18 6 6 18" /> },
  expand: {
    size: 16,
    strokeWidth: 2.2,
    body: <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />,
  },
  more: {
    size: 18,
    strokeWidth: 0,
    filled: true,
    body: (
      <>
        <circle cx="5" cy="12" r="2" />
        <circle cx="12" cy="12" r="2" />
        <circle cx="19" cy="12" r="2" />
      </>
    ),
  },
  'x-small': { size: 16, strokeWidth: 2.6, body: <path d="M7 7l10 10M17 7 7 17" /> },
  back: { size: 16, strokeWidth: 2.4, body: <path d="m15 6-6 6 6 6" /> },
  /** The prototype's I.fwd: a row chevron that opens a page (Player clubs card, #766) */
  forward: { size: 16, strokeWidth: 2.4, body: <path d="m9 6 6 6-6 6" /> },
  arrow: { size: 18, strokeWidth: 2.2, body: <path d="M5 12h14M13 6l6 6-6 6" /> },
  play: { size: 16, strokeWidth: 0, filled: true, body: <path d="M7 4.5v15l13-7.5z" /> },
  pause: {
    size: 16,
    strokeWidth: 0,
    filled: true,
    body: (
      <>
        <rect x="6" y="4.5" width="4" height="15" rx="1" />
        <rect x="14" y="4.5" width="4" height="15" rx="1" />
      </>
    ),
  },
  pin: {
    size: 18,
    strokeWidth: 2.2,
    body: (
      <>
        <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
        <circle cx="12" cy="9.5" r="2.5" />
      </>
    ),
  },
  calendar: {
    size: 18,
    strokeWidth: 2.2,
    body: (
      <>
        <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
        <path d="M3.5 10h17M8 3v4M16 3v4" />
      </>
    ),
  },
  search: {
    size: 16,
    strokeWidth: 2.2,
    body: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </>
    ),
  },
  user: {
    size: 14,
    strokeWidth: 2.2,
    body: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0" />
      </>
    ),
  },
  copy: {
    size: 16,
    strokeWidth: 2.2,
    body: (
      <>
        <rect x="8" y="8" width="12" height="12" rx="2" />
        <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
      </>
    ),
  },
  qr: {
    size: 16,
    strokeWidth: 2.2,
    body: (
      <>
        <rect x="3.5" y="3.5" width="6" height="6" rx="1" />
        <rect x="14.5" y="3.5" width="6" height="6" rx="1" />
        <rect x="3.5" y="14.5" width="6" height="6" rx="1" />
        <path d="M14.5 14.5h2v2M20.5 14.5v6h-6M17.5 18.5h.01" />
      </>
    ),
  },
  edit: {
    size: 16,
    strokeWidth: 2.2,
    body: (
      <>
        <path d="M4 20h4L19 9l-4-4L4 16v4z" />
        <path d="m13.5 6.5 4 4" />
      </>
    ),
  },
  external: {
    size: 14,
    strokeWidth: 2.2,
    body: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  },
  // Generate again (SHEETS.suggest, I.swap; was Reshuffle): two arrows trading places.
  swap: {
    size: 18,
    strokeWidth: 2,
    body: (
      <>
        <path d="M7 4L3 8l4 4" />
        <path d="M3 8h14" />
        <path d="M17 20l4-4-4-4" />
        <path d="M21 16H7" />
      </>
    ),
  },
  list: {
    size: 18,
    strokeWidth: 2.2,
    body: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  },
  grid: {
    size: 18,
    strokeWidth: 2.2,
    body: (
      <>
        <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
      </>
    ),
  },
  // Preparation header (owner request, November 10, 2026; rotra-queue.html I.link / post / trash / ban).
  share: {
    size: 16,
    strokeWidth: 2.2,
    body: (
      <>
        <circle cx="6" cy="12" r="2.5" />
        <circle cx="18" cy="6" r="2.5" />
        <circle cx="18" cy="18" r="2.5" />
        <path d="m8.2 10.8 7.6-3.6M8.2 13.2l7.6 3.6" />
      </>
    ),
  },
  link: {
    size: 16,
    strokeWidth: 2.2,
    body: (
      <>
        <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" />
        <path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" />
      </>
    ),
  },
  megaphone: {
    size: 16,
    strokeWidth: 2.2,
    body: (
      <>
        <path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" />
        <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
      </>
    ),
  },
  bell: {
    size: 18,
    strokeWidth: 2.2,
    body: (
      <>
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </>
    ),
  },
  announcement: {
    size: 18,
    strokeWidth: 2.2,
    body: (
      <>
        <path d="m3 11 18-5v12L3 14v-3z" />
        <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
      </>
    ),
  },
  court: {
    size: 18,
    strokeWidth: 2.2,
    body: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M3 12h18M12 4v16" />
      </>
    ),
  },
  mail: {
    size: 18,
    strokeWidth: 2.2,
    body: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m3 7 9 6 9-6" />
      </>
    ),
  },
  trophy: {
    size: 18,
    strokeWidth: 2.2,
    body: (
      <>
        <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z" />
        <path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" />
      </>
    ),
  },
  trash: {
    size: 16,
    strokeWidth: 2.2,
    body: (
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
    ),
  },
  ban: {
    size: 16,
    strokeWidth: 2.2,
    body: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m5.6 5.6 12.8 12.8" />
      </>
    ),
  },
  members: {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />
      </>
    ),
  },
  'calendar-month': {
    size: 20,
    strokeWidth: 2,
    body: (
      <>
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18" />
      </>
    ),
  },
  activity: {
    size: 20,
    strokeWidth: 2,
    body: (
      <path d="M12 2v4M12 18v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M2 12h4M18 12h4M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8" />
    ),
  },
} satisfies Record<string, IconDef>

export type IconName = keyof typeof ICONS
