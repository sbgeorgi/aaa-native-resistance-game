import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@fontsource/cinzel/latin-600.css';
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/spectral/latin-400.css';
import '@fontsource/spectral/latin-400-italic.css';
import '@fontsource-variable/manrope/index.css';
import '@fontsource/barlow-condensed/latin-500.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Araya · Isles of Resistance',
  description:
    'An original single-player 3D adventure across a fictional Caribbean archipelago. Explore the islands, awaken their spirits and free the harbors.',
};
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#071718',
  viewportFit: 'cover',
};
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
