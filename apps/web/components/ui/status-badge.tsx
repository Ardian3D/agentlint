import { Badge } from "./badge";

export function StatusBadge({ status }: { status: string }) {
  if (status === "completed") {
    return <Badge variant="success">Completed</Badge>;
  }
  if (status === "processing") {
    return (
      <Badge variant="lavender">
        <span
          className="al-pulse inline-block h-1.5 w-1.5 rounded-full bg-[var(--al-color-lavender-deep)]"
          aria-hidden="true"
        />
        Processing
      </Badge>
    );
  }
  if (status === "rejected") {
    return <Badge variant="warning">Rejected</Badge>;
  }
  if (status === "timed_out") {
    return <Badge variant="warning">Timed out</Badge>;
  }
  if (status === "failed") {
    return <Badge variant="danger">Failed</Badge>;
  }
  return <Badge variant="muted">{status}</Badge>;
}
