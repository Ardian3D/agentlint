import { EmptyState } from "../components/ui/empty-state";

export default function NotFound() {
  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-16"
    >
      <EmptyState
        title="Page not found"
        body="The page or report you requested is not available."
        actionHref="/"
        actionLabel="Back to home"
      />
    </main>
  );
}
