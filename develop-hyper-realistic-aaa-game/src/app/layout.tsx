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
  title: 'Tideborn: Sovereign Isles',
  description:
    'An open-world adventure across the Sovereign Isles. Journey as Amana, a harbor pilot returned by the sea.',
  icons: { icon: '/sun.svg' },
}
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#081818',
  viewportFit: 'cover',
}
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
