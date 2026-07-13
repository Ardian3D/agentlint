import type { Metadata } from "next";
import { PageShell } from "../../../components/page-shell";
import { StatusPoller } from "../../../components/status-poller";

export const metadata: Metadata = {
  title: "Audit status",
  robots: { index: false, follow: false },
};

export default async function AuditStatusPage({
  params,
}: {
  params: Promise<{ publicHandle: string }>;
}) {
  const { publicHandle } = await params;

  return (
    <PageShell>
      <div className="relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_40%_at_50%_0%,rgba(124,108,240,0.1),transparent_60%)]"
          aria-hidden="true"
        />
        <div className="al-container-md relative z-[1] py-12 sm:py-16">
          <StatusPoller publicHandle={publicHandle} />
        </div>
      </div>
    </PageShell>
  );
}
