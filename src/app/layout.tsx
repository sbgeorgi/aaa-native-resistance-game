import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import '@fontsource/cinzel/latin-500.css'
import '@fontsource/cinzel/latin-600.css'
import '@fontsource/cinzel/latin-700.css'
import '@fontsource/marcellus/latin-400.css'
import '@fontsource/manrope/latin-500.css'
import '@fontsource/manrope/latin-600.css'
import '@fontsource/manrope/latin-700.css'
import './globals.css'

export const metadata: Metadata = {
  title: 'Tideborn: Sovereign Isles | World Playtest',
  description: 'Playtest the living world of Tideborn. Sail the windward passage, hone your combat, and explore the flora and fauna of the Sovereign Isles.',
  icons: { icon: '/sun.svg' },
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0a1012', viewportFit: 'cover' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>
}
