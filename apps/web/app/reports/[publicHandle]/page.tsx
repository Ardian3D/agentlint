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
      <div className="al-container-lg py-10 sm:py-14">
        {errorMessage && (
          <ErrorState
            title="Report unavailable"
            body={errorMessage}
            actionHref="/audit"
            actionLabel="Start a new audit"
          />
        )}
        {report && report.status !== "completed" && (
          <ErrorState
            title="Report unavailable"
            body={publicTerminalMessage(report.status)}
            actionHref="/audit"
            actionLabel="Start a new audit"
          />
        )}
        {report && report.status === "completed" && <ReportView report={report} />}
      </div>
    </PageShell>
  );
}
