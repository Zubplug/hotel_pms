import { redirect } from 'next/navigation';

export default function NewReservationPartyPage() {
  redirect('/frontdesk/reservations/new?mode=party');
}
