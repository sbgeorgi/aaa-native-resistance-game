import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Cinzel, Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const cinzel = Cinzel({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-cinzel",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jakarta",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "600"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "ARAYA: TIDEBORN — Sovereign Isles",
  description:
    "An expansive 3D open-world Caribbean resistance RPG uniting Araya and Tideborn — explore 7 islands, wield 7 weapons, sail galleons, awaken Zemí shrines, and confront mythical & colonial foes.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${cinzel.variable} ${jakarta.variable} ${mono.variable}`}>
      <body className="bg-[#070b10] text-[#f5ead6] font-sans antialiased overflow-hidden select-none">
        {children}
      </body>
    </html>
  );
}
