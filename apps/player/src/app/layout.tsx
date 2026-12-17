import { getThemeScript } from '@rotra/ui/theme-provider/script'
import { Analytics } from '@vercel/analytics/next'
import { SpeedInsights } from '@vercel/speed-insights/next'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { PlayerShell } from '@/app/_components/player-shell/PlayerShell'
import { readPlayerGoogleSignInEnabled } from '@/feature-flags/readPlayerGoogleSignInEnabled'
import { AppProviders } from '@/providers/AppProviders'
import { PlayerFlagsProvider } from '@/providers/PlayerFlagsProvider'
import { THEME_STORAGE_KEY } from '@/providers/themeStorageKey'
import { fontVariables } from './fonts'
import './globals.css'

export const metadata: Metadata = {
  title: 'ROTRA Player Information',
  description: 'Player profiles, shared rank and the leaderboard.',
  appleWebApp: { capable: true, title: 'ROTRA Player', statusBarStyle: 'black' },
}

export const viewport: Viewport = {
  themeColor: '#0b0b0c',
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const googleSignIn = await readPlayerGoogleSignInEnabled()
  return (
    // suppressHydrationWarning: the theme script may switch data-theme before React hydrates
    <html lang="en" data-theme="dark" className={fontVariables} suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: fixed script from @rotra/ui; applies the remembered theme before first paint */}
        <script dangerouslySetInnerHTML={{ __html: getThemeScript(THEME_STORAGE_KEY) }} />
      </head>
      <body>
        <AppProviders>
          <PlayerFlagsProvider googleSignIn={googleSignIn}>
            <PlayerShell>{children}</PlayerShell>
          </PlayerFlagsProvider>
        </AppProviders>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  )
}
