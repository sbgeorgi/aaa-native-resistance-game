import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import '@fontsource/manrope/latin-400.css'
import '@fontsource/manrope/latin-500.css'
import '@fontsource/manrope/latin-600.css'
import '@fontsource/manrope/latin-700.css'
import '@fontsource/cinzel/latin-400.css'
import '@fontsource/cinzel/latin-500.css'
import '@fontsource/cinzel/latin-600.css'
import './globals.css'
import './world.css'
export const metadata: Metadata = { title: 'Tideborn — Sovereign Isles', description: 'An open-world Caribbean adventure. Sail the archipelago as Amana, explore the Star Vault, and unite the Sovereign Isles.', icons: { icon: '/tideborn.svg' } }
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#111511' }
export default function RootLayout({ children }: {children:ReactNode}) { return <html lang="en"><body>{children}</body></html> }
