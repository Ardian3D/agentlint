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
      <div className="al-container py-14 sm:py-20 lg:py-24">
        <StatusPoller publicHandle={publicHandle} />
      </div>
    </PageShell>
  );
}
