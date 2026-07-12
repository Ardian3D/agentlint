export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-[var(--al-color-border)] pt-8 text-sm text-[var(--al-color-charcoal-muted)]">
      <p className="max-w-3xl leading-6">
        AgentLint performs passive public readiness audits. It is not a penetration test, formal
        security certification, or long-term uptime monitor. Only public targets you are authorized
        to test should be submitted. Response bodies are not persisted.
      </p>
      <p className="mt-4">
        © {new Date().getFullYear()} AgentLint. Built as a durable developer platform.
      </p>
    </footer>
  );
}
