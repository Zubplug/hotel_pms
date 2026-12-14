import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getPmsAppOrigin } from "@/lib/app-origins";

export default async function PortalRoot() {
  const session = await auth();
  if (!session?.user) redirect("/portal/login");
  if ((session.user as { isLodgeCoreAdmin?: boolean }).isLodgeCoreAdmin) {
    redirect(`${getPmsAppOrigin()}/hq`);
  }
  redirect("/portal/dashboard");
}
