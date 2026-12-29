'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { ArrowLeft, Car, CheckCircle2, MapPin, Navigation } from 'lucide-react';
import { api } from '@/lib/api/client';

type CabRide = {
  _id: string;
  status: string;
  scheduledPickupAt?: string;
  requestedAt?: string;
  completedAt?: string;
  pickupLocation?: { address?: string };
  dropLocation?: { address?: string };
  acceptedDriverId?: { name?: string; vehicleNumber?: string; upiId?: string };
  fare?: { estimated?: number; final?: number; details?: { rideClass?: string; rideClassName?: string } };
  payment?: { status?: string };
  flexySubscriptionId?: string;
};

export default function CabRideDetailsPage() {
  const { rideId } = useParams<{ rideId: string }>();
  const [qrUrl, setQrUrl] = useState('');
  const { data: ride, isLoading, isError } = useQuery({
    queryKey: ['customer', 'cab-ride', rideId],
    queryFn: () => api.get<CabRide>(`/rides/${rideId}`),
    select: (response) => response.data,
    enabled: Boolean(rideId),
    refetchInterval: (query) => query.state.data?.data?.payment?.status === 'completed' ? false : 15_000,
  });

  useEffect(() => {
    const fare = ride?.fare?.final;
    const upi = ride?.acceptedDriverId?.upiId;
    if (ride?.status !== 'COMPLETED' || ride.payment?.status === 'completed' || ride.flexySubscriptionId || !fare || !upi) return;
    const url = new URL('upi://pay');
    url.searchParams.set('pa', upi);
    url.searchParams.set('pn', ride.acceptedDriverId?.name || 'Urban Commuto driver');
    url.searchParams.set('am', String(fare));
    url.searchParams.set('cu', 'INR');
    url.searchParams.set('tn', `Urban Commuto cab ${ride._id.slice(-6)}`);
    let cancelled = false;
    QRCode.toDataURL(url.toString(), { width: 240, margin: 1 }).then((value) => { if (!cancelled) setQrUrl(value); }).catch(() => { if (!cancelled) setQrUrl(''); });
    return () => { cancelled = true; };
  }, [ride?._id, ride?.status, ride?.fare?.final, ride?.payment?.status, ride?.flexySubscriptionId, ride?.acceptedDriverId?.upiId, ride?.acceptedDriverId?.name]);

  return <div className="flow-page cab-ride-details">
    <Link href="/customer/my-trips" className="flow-inline-link"><ArrowLeft size={16} /> My Mobility</Link>
    <div className="flow-hero"><div><span className="flow-eyebrow">Cab service</span><h1>Ride details</h1><p>Booking {rideId?.slice(-6).toUpperCase()}</p></div><div className="flow-hero-icon"><Car size={26} /></div></div>
    {isLoading ? <p className="flow-loading">Loading your ride…</p> : isError || !ride ? <p className="flow-error" role="alert">Could not load this ride.</p> : <div className="flow-card" style={{ marginTop: 20 }}>
      <div className="flow-status">{ride.status.replaceAll('_', ' ')}</div>
      {['PENDING', 'ACCEPTED', 'DRIVER_ARRIVING', 'IN_PROGRESS'].includes(ride.status) && <Link href={`/customer/track/${ride._id}`} className="trip-track-link"><Navigation size={15} /> Track live <ArrowLeft size={15} style={{ transform: 'rotate(180deg)' }} /></Link>}
      <div className="flow-summary-row"><span>Pickup</span><strong><MapPin size={13} /> {ride.pickupLocation?.address || '—'}</strong></div>
      <div className="flow-summary-row"><span>Destination</span><strong>{ride.dropLocation?.address || '—'}</strong></div>
      <div className="flow-summary-row"><span>Travel time</span><strong>{new Date(ride.scheduledPickupAt || ride.requestedAt || ride.completedAt || 0).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</strong></div>
      {ride.acceptedDriverId && <div className="flow-summary-row"><span>Driver</span><strong>{ride.acceptedDriverId.name || 'Assigned driver'}{ride.acceptedDriverId.vehicleNumber ? ` · ${ride.acceptedDriverId.vehicleNumber}` : ''}</strong></div>}
      {ride.fare?.details?.rideClassName && <div className="flow-summary-row"><span>Ride</span><strong>{ride.fare.details.rideClassName}</strong></div>}
      <div className="flow-total"><span>{ride.status === 'COMPLETED' ? 'Final fare' : 'Estimated fare'}</span><strong>₹{ride.fare?.final ?? ride.fare?.estimated ?? '—'}</strong></div>
      {ride.status === 'COMPLETED' && <section className="cab-ride-payment" aria-label="Cab payment">
        {ride.flexySubscriptionId ? <p className="flow-status">Covered by your Flexy pass. No payment is due.</p>
          : ride.payment?.status === 'completed' ? <p className="flow-status"><CheckCircle2 size={18} /> Payment received</p>
          : <><h2>Pay after your ride</h2><p>Pay the final fare to your driver, then ask them to confirm it was received.</p>{qrUrl ? <><Image unoptimized src={qrUrl} width={220} height={220} alt={`UPI QR for ₹${ride.fare?.final}`} /><p>UPI: {ride.acceptedDriverId?.upiId}</p></> : <p>Ask your driver for their UPI QR code.</p>}</>}
      </section>}
    </div>}
  </div>;
}
