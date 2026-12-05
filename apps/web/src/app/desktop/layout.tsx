import DesktopUpdateBanner from '@/components/desktop/DesktopUpdateBanner';

export default function DesktopLayout({ children }: { children: React.ReactNode }) {
  // Purely presentation layout. No NextAuth check here!
  // The Desktop Auth Guard will handle checking the POS Operator Session via IPC.
  return (
    <div className="h-screen w-full bg-[#070d18] text-slate-100 overflow-hidden flex flex-col">
      <DesktopUpdateBanner />
      {children}
    </div>
  );
}
