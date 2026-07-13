import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "AgentLint — Agent readiness audits",
    template: "%s · AgentLint",
  },
  description:
    "AgentLint audits AI agents, MCP services, APIs, and agent-native applications before launch with deterministic checks and optional advisory guidance.",
  applicationName: "AgentLint",
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "AgentLint",
    description: "Passive public readiness audits for agents, MCP services, and APIs.",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[var(--al-z-skip)] focus:rounded-[var(--al-radius-md)] focus:bg-white focus:px-3 focus:py-2 focus:shadow-[var(--al-shadow-md)]"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
