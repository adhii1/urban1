import type { TripEntry } from '@/lib/hooks/useCustomerQueries';

export function PickupOtp({ code }: { code?: string }) {
  if (!code) return null;

  return (
    <section className="track-otp" aria-label="Your pickup OTP">
      <span><small>Your pickup OTP</small><strong>{code}</strong></span>
      <p>Share this code with your driver when you board.</p>
    </section>
  );
}

export function CommutePickupOtp({ trip }: { trip: TripEntry }) {
  const entry = trip.myEntry;
  if (!entry?.otp || entry.otp.verified) return null;
  if (!['SCHEDULED', 'ACCEPTED', 'IN_PROGRESS'].includes(trip.status)) return null;
  if (!['ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED'].includes(entry.status || '')) return null;

  return <PickupOtp code={entry.otp.code} />;
}
