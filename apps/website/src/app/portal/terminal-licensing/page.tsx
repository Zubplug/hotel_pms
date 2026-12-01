import { redirect } from "next/navigation";
import { auth } from "@/auth";
import prisma from "@hotel-pms/db";
import { PortalShell } from "@/components/portal-shell";
import { getDesktopReleases } from "@/lib/desktop-releases";
import { TerminalLicensingWorkspace } from "./TerminalLicensingWorkspace";

export const dynamic = "force-dynamic";

export default async function TerminalLicensingPage() {
  const session = await auth();
  const user = session?.user as
    | { organizationId?: string; name?: string | null; email?: string | null }
    | undefined;

  if (!user?.organizationId) {
    redirect("/portal/login");
  }

  const [org, releases] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: user.organizationId },
      select: { name: true },
    }),
    getDesktopReleases(),
  ]);

  return (
    <PortalShell
      orgName={org?.name ?? undefined}
      userName={user.name ?? user.email ?? undefined}
    >
      <TerminalLicensingWorkspace releases={releases} />
    </PortalShell>
  );
}
