import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { PortalShell } from "@/components/portal-shell";
import { loadSubscriptionData } from "../load-subscription-data";
import { SubscriptionSubnav } from "../SubscriptionSubnav";
import SubscriptionCatalogue from "../SubscriptionCatalogue";

export const dynamic = "force-dynamic";

export default async function SubscriptionPlansPage() {
  const session = await auth();
  const user = session?.user as
    | { organizationId?: string; name?: string | null; email?: string | null }
    | undefined;
  if (!user?.organizationId) redirect("/portal/login");

  const data = await loadSubscriptionData(user.organizationId);

  return (
    <PortalShell userName={user.name ?? user.email ?? undefined}>
      <div className="lp-page-header">
        <div>
          <div className="lp-kicker">Billing & Plans</div>
          <h1 className="lp-page-title">Plans & Add-ons</h1>
          <p className="lp-page-sub">
            Compare plans, add property-level modules, or upgrade your subscription.
          </p>
        </div>
      </div>

      <SubscriptionSubnav />

      <SubscriptionCatalogue
        plans={data.plans}
        addOns={data.addOns}
        discounts={data.discounts}
        properties={data.checkoutProperties}
        activeAddonCodes={data.activeAddonCodes}
        activeAddonPropertyIds={data.activeAddonPropertyIds}
        currentPlanCode={data.subscription?.planCode ?? null}
        isTrialing={data.subscription?.status === "TRIALING"}
        hasActiveBaseSubscription={data.hasActiveBaseSubscription}
        trialEligible={data.trialEligible}
      />
    </PortalShell>
  );
}
