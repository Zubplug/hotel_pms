import ConsultationRoomClient from './ConsultationRoomClient';

export function generateStaticParams() {
  return process.env.NEXT_PUBLIC_IS_DESKTOP === 'true'
    ? [{ id: '__desktop__' }]
    : [];
}

export default function Page() {
  return <ConsultationRoomClient />;
}