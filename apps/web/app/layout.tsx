import type { Metadata } from "next";
import { Geist, Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { Web3Providers } from "../components/web3-providers";
import "./globals.css";

const geistSans = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

const display = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
  weight: ["500", "600", "700", "800"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://agentlint.aimlabs.web.id"),
  title: {
    default: "AgentLint — Agent readiness audits",
    template: "%s · AgentLint",
  },
  description:
    "AgentLint audits AI agents, MCP services, APIs, and agent-native applications before launch with deterministic checks and optional advisory guidance.",
  applicationName: "AgentLint",
  alternates: {
    // "./" resolves against metadataBase per route path.
    canonical: "./",
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "AgentLint",
    description: "Passive public readiness audits for agents, MCP services, and APIs.",
    url: "./",
    siteName: "AgentLint",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${display.variable}`}>
      <body className={geistSans.className}>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[var(--al-z-skip)] focus:rounded-[var(--al-radius-md)] focus:bg-white focus:px-3 focus:py-2 focus:shadow-[var(--al-shadow-md)]"
        >
          Skip to content
        </a>
        <Web3Providers>{children}</Web3Providers>
      </body>
    </html>
  );
}
