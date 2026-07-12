import type { Metadata } from "next";
import { SiteFooter } from "../../../components/site-footer";
import { SiteHeader } from "../../../components/site-header";
import { ReportView } from "../../../components/report-view";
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
      errorMessage = "Report is temporarily unavailable.";
    }
  }

  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-screen w-full max-w-4xl flex-col px-6 py-10 sm:px-8"
    >
      <SiteHeader />
      <div className="mt-12">
        {errorMessage && (
          <section
            className="rounded-[16px] border border-[var(--al-color-border)] bg-white p-6 shadow-[var(--al-shadow-sm)]"
            role="alert"
          >
            <h1 className="text-2xl font-semibold">Report not available</h1>
            <p className="mt-3 text-sm text-[var(--al-color-charcoal-muted)]">{errorMessage}</p>
          </section>
        )}
        {report && report.status !== "completed" && (
          <section className="rounded-[16px] border border-[var(--al-color-border)] bg-white p-6 shadow-[var(--al-shadow-sm)]">
            <h1 className="text-2xl font-semibold">Report status</h1>
            <p className="mt-3 text-sm text-[var(--al-color-charcoal-muted)]">
              {publicTerminalMessage(report.status)}
            </p>
          </section>
        )}
        {report && report.status === "completed" && <ReportView report={report} />}
      </div>
      <div className="mt-16">
        <SiteFooter />
      </div>
    </main>
  );
}
