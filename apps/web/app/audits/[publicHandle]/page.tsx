import type { Metadata } from "next";
import { PageShell } from "../../../components/page-shell";
import { StatusPoller } from "../../../components/status-poller";
import { ErrorState } from "../../../components/ui/empty-state";
import { isValidPublicHandle } from "../../../lib/safe-product-url";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Audit status",
  robots: { index: false, follow: false, nocache: true },
  other: {
    "X-Robots-Tag": "noindex, nofollow",
  },
};

/**
 * Audit status route — opaque publicHandle only.
 * Does not call notFound() for upstream API failures; StatusPoller handles
 * true 404 vs timeout/5xx. Invalid handle shapes show a safe empty state.
 */
export default async function AuditStatusPage({
  params,
}: {
  params: Promise<{ publicHandle: string }>;
}) {
  const { publicHandle: raw } = await params;
  // Next may deliver encoded segments; decode once safely.
  let publicHandle = raw;
  try {
    publicHandle = decodeURIComponent(raw);
  } catch {
    publicHandle = raw;
  }

  if (!isValidPublicHandle(publicHandle)) {
    return (
      <PageShell>
        <div className="al-container py-14 sm:py-20 lg:py-24">
          <ErrorState
            title="Audit not found"
            body="This audit link is invalid or no longer available. Share links use an opaque handle — internal identifiers are never accepted."
            actionHref="/audit"
            actionLabel="Start a new audit"
          />
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div className="al-container py-14 sm:py-20 lg:py-24">
        <StatusPoller publicHandle={publicHandle} />
      </div>
    </PageShell>
  );
}
