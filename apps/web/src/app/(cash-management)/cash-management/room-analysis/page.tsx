import { Metadata } from 'next';
import { RoomAnalysisClient } from './client';

export const metadata: Metadata = {
  title: 'Room Analysis | Cash Management',
};

export default function RoomAnalysisPage() {
  return <div className="min-h-full bg-[#f6f7f9] text-slate-900"><RoomAnalysisClient /></div>;
}
