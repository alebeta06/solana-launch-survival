import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Inter, Space_Grotesk } from "next/font/google";
import "./globals.css";

// Self-hosted at build time by next/font (no request to Google from the visitor's browser).
const inter = Inter({ subsets: ["latin"], variable: "--font-text", display: "swap" });
const display = Space_Grotesk({ subsets: ["latin"], variable: "--font-display", display: "swap" });

export const metadata: Metadata = {
  title: "Solana launch survival",
  description: "How many tokens from each Solana launchpad are still alive — with censoring (Kaplan-Meier).",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${display.variable}`}>
      <body>{children}</body>
    </html>
  );
}
