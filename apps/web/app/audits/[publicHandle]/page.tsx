import type { Metadata } from "next";
import { SiteFooter } from "../../../components/site-footer";
import { SiteHeader } from "../../../components/site-header";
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
    <main
      id="main-content"
      className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-6 py-10 sm:px-8"
    >
      <SiteHeader />
      <div className="mt-12">
        <StatusPoller publicHandle={publicHandle} />
      </div>
      <div className="mt-16">
        <SiteFooter />
      </div>
    </main>
  );
}
