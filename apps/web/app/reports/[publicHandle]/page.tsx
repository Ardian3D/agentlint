import type { Metadata } from "next";
import { PageShell } from "../../../components/page-shell";
import { ReportView } from "../../../components/report-view";
import { ErrorState } from "../../../components/ui/empty-state";
import { fetchPublicReport, ApiClientError } from "../../../lib/api-client";
import { publicTerminalMessage } from "../../../lib/presentation";

export const metadata: Metadata = {
  title: "Audit report",
  robots: { index: false, follow: false, nocache: true },
  other: {
    "X-Robots-Tag": "noindex, nofollow",
  },
};

export default async function ReportPage({
  params,
}: {
  params: Promise<{ publicHandle: string }>;
}) {
  const { publicHandle } = await params;

  let report = null as Awaited<ReturnType<typeof fetchPublicReport>> | null;
  let errorMessage: string | null = null;

  try {
    report = await fetchPublicReport(publicHandle);
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 404) {
      errorMessage = "Report not found. Check the share link and try again.";
    } else {
      errorMessage = "Report is temporarily unavailable. Please try again in a moment.";
    }
  }

  return (
    <PageShell>
      <div className="relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_55%_35%_at_80%_0%,rgba(124,108,240,0.1),transparent_55%)]"
          aria-hidden="true"
        />
        <div className="al-container-lg relative z-[1] py-12 sm:py-16">
          {errorMessage && (
            <ErrorState
              title="Report not available"
              body={errorMessage}
              actionHref="/audit"
              actionLabel="Start a new audit"
            />
          )}
          {report && report.status !== "completed" && (
            <ErrorState
              title="Report status"
              body={publicTerminalMessage(report.status)}
              actionHref="/audit"
              actionLabel="Start a new audit"
            />
          )}
          {report && report.status === "completed" && <ReportView report={report} />}
        </div>
      </div>
    </PageShell>
  );
}
