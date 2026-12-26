import React from 'react';

export const metadata = {
  title: 'LodgeCore Hub',
  description: 'Central workspace selector for authorized LodgeCore users',
};

export default function HubLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#f6f7f9] font-sans text-slate-900 antialiased">
      {children}
    </div>
  );
}
