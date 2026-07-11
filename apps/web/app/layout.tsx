import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AgentLint",
  description:
    "AgentLint audits AI agents, MCP services, APIs, and agent-native applications before launch.",
  applicationName: "AgentLint",
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
