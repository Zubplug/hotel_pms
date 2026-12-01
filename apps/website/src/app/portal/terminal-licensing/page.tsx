import { PortalShell } from "@/components/portal-shell";
import { TerminalLicensingWorkspace } from "./TerminalLicensingWorkspace";

export default function TerminalLicensingPage() {
  return (
    <PortalShell orgName={undefined} userName={undefined}>
      <TerminalLicensingWorkspace />
    </PortalShell>
  );
}
