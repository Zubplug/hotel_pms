import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { LogOut } from 'lucide-react';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function SubscriptionExpiredPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const user = session.user as any;
  const isSpa = false;

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#040814] text-slate-100">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.14]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.12) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse at center, black 40%, transparent 85%)',
        }}
      />

      <main className="relative z-10 mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center px-6 py-16 text-center">
        <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/10 text-amber-300">
          <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" strokeLinecap="round" />
          </svg>
        </div>

        <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-amber-300/80">
          Subscription expired
        </p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
          Your LodgeCore subscription has expired
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-400">
          Access to the console is paused because the subscription for your organisation
          {user.organizationId ? '' : ''} is no longer active. Please contact your
          administrator or LodgeCore support to renew. Once renewed, sign in again to
          continue.
        </p>

        {user.subscriptionExpiresAt && (
          <p className="mt-3 text-xs text-slate-500">
            Last active period ended on{' '}
            {new Date(user.subscriptionExpiresAt).toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
            .
          </p>
        )}

        <div className="mt-8 w-full max-w-md rounded-2xl border border-white/[0.1] bg-white/[0.03] p-6 text-left backdrop-blur-md">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
            LodgeCore contact
          </p>
          <div className="mt-3 space-y-2 text-sm text-slate-200">
            <p>
              Email:{' '}
              <a
                href="mailto:support@lodgecore.com"
                className="font-semibold text-indigo-300 hover:text-indigo-200"
              >
                support@lodgecore.com
              </a>
            </p>
            <p>
              Website:{' '}
              <a
                href="https://lodgecore.zubplug.com.ng"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-indigo-300 hover:text-indigo-200"
              >
                lodgecore.zubplug.com.ng
              </a>
            </p>
            <p className="text-xs text-slate-400">
              Ask your administrator to align with LodgeCore for subscription renewal and
              plan upgrades.
            </p>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:bg-white/[0.08]"
          >
            Back to sign in
          </Link>
          <form action="/api/auth/signout" method="post">
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-[0_12px_32px_-8px_rgba(99,102,241,0.6)] transition hover:brightness-110"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
