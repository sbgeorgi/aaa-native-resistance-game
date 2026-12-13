import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Cinzel, Barlow_Condensed, Spectral } from "next/font/google";
import "./globals.css";

const cinzel = Cinzel({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-cinzel",
});

const barlow = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-barlow",
});

const spectral = Spectral({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-spectral",
});

export const metadata: Metadata = {
  title: "Araya: Tideborn — Sovereign Isles",
  description:
    "An expansive 3D open-world Caribbean archipelago action-RPG uniting Araya and Tideborn. Sail six living islands, master six weapons and ancestral tide powers, awaken ancient shrines, and free the Sovereign Isles.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${cinzel.variable} ${barlow.variable} ${spectral.variable}`}
    >
      <body className="bg-[#060b12] text-stone-100 antialiased overflow-hidden select-none">
        {children}
      </body>
    </html>
  );
}
