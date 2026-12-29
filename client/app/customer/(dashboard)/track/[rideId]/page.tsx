'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useParams } from 'next/navigation';
import QRCode from 'qrcode';
import {
  ArrowLeft, Check, ChevronRight, Copy, IndianRupee, Loader,
  Navigation, Phone, RefreshCw, Share2, ShieldAlert, Star,
} from 'lucide-react';
import LiveRideMap from '@/components/shared/LiveRideMap';
import { api } from '@/lib/api/client';
import { useRideTracking, type TrackedRide } from '@/lib/hooks/useRideTracking';
import { useToastStore } from '@/stores/toastStore';

const STEPS = ['Requested', 'Driver assigned', 'Pickup', 'On trip', 'Arrived'];

function stepIndex(status?: string) {
  if (status === 'COMPLETED') return 4;
  if (status === 'IN_PROGRESS') return 3;
  if (status === 'DRIVER_ARRIVING') return 2;
  if (status === 'ACCEPTED' || status === 'RESERVED') return 1;
  return 0;
}

function statusCopy(ride: TrackedRide, eta?: number) {
  switch (ride.status) {
    case 'SCHEDULED': return { title: 'Ride scheduled', detail: `Pickup ${ride.scheduledPickupAt ? new Date(ride.scheduledPickupAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'at your selected time'}` };
    case 'PENDING': return { title: 'Finding your driver', detail: 'We are matching you with a nearby driver.' };
    case 'ACCEPTED': return { title: 'Driver assigned', detail: eta ? `Arriving at pickup in about ${eta} min` : 'Your driver is on the way to the pickup point.' };
    case 'DRIVER_ARRIVING': return ride.arrivedAt
      ? { title: 'Your driver has arrived', detail: 'Meet at the pickup point and share your ride OTP.' }
      : { title: 'Driver is arriving', detail: eta ? `About ${eta} min away from pickup` : 'Your driver is heading to the pickup point.' };
    case 'IN_PROGRESS': return { title: 'You are on your way', detail: eta ? `About ${eta} min to your destination` : 'Sit back — your trip is in progress.' };
    case 'COMPLETED': return { title: 'You have arrived', detail: 'Thanks for riding with Urban Commuto.' };
    case 'CANCELLED': return { title: 'Ride cancelled', detail: ride.cancellationFee ? `Cancellation fee: ₹${ride.cancellationFee}` : 'This ride was cancelled.' };
    case 'EXPIRED': return { title: 'No driver available', detail: 'No nearby driver accepted this request. Please try again.' };
    default: return { title: 'Your ride', detail: 'Live trip details' };
  }
}

export default function LiveTrackingPage() {
  const params = useParams<{ rideId: string }>();
  const rideId = params.rideId;
  const { ride, driverPosition, loading, error, connected, refresh } = useRideTracking(rideId);
  const addToast = useToastStore((state) => state.addToast);
  const [routeInfo, setRouteInfo] = useState<{ distanceKm: number; durationMinutes: number; routed: boolean } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [sosBusy, setSosBusy] = useState(false);
  const [rating, setRating] = useState(0);
  const [ratingSubmitted, setRatingSubmitted] = useState(false);
  const [qrUrl, setQrUrl] = useState('');

  const driver = ride?.acceptedDriverId;
  const driverCoordinates = driverPosition?.coordinates || driver?.currentLocation?.coordinates;
  const eta = driverPosition?.etaType === 'drop' && ride?.status === 'IN_PROGRESS'
    ? driverPosition.etaMinutes
    : driverPosition?.etaType === 'pickup'
      ? driverPosition.etaMinutes
      : routeInfo?.durationMinutes;
  const copy = ride ? statusCopy(ride, eta) : null;
  const currentStep = stepIndex(ride?.status);
  const isActive = ride ? !['COMPLETED', 'CANCELLED', 'EXPIRED'].includes(ride.status) : false;
  const canCancel = ride ? ['PENDING', 'SCHEDULED', 'ACCEPTED', 'DRIVER_ARRIVING'].includes(ride.status) : false;

  useEffect(() => {
    const fare = ride?.fare?.final;
    const upi = driver?.upiId;
    if (!ride || ride.status !== 'COMPLETED' || ride.payment?.status === 'completed' || ride.flexySubscriptionId || !fare || !upi) return;
    const url = new URL('upi://pay');
    url.searchParams.set('pa', upi);
    url.searchParams.set('pn', driver?.name || 'Urban Commuto driver');
    url.searchParams.set('am', String(fare));
    url.searchParams.set('cu', 'INR');
    url.searchParams.set('tn', `Urban Commuto cab ${ride._id.slice(-6)}`);
    let cancelled = false;
    QRCode.toDataURL(url.toString(), { width: 220, margin: 1 }).then((value) => { if (!cancelled) setQrUrl(value); }).catch(() => {});
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driver?.name, driver?.upiId, ride?._id, ride?.status, ride?.fare?.final, ride?.payment?.status, ride?.flexySubscriptionId]);

  const shareTrip = async () => {
    if (!ride) return;
    const url = `${window.location.origin}/customer/track/${ride._id}`;
    const text = `Track my Urban Commuto ride: ${ride.pickupLocation.address} → ${ride.dropLocation.address}`;
    try {
      if (navigator.share) await navigator.share({ title: 'My Urban Commuto ride', text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); addToast('Trip link copied. Share it with someone you trust.', 'success'); }
    } catch { /* user dismissed share sheet */ }
  };

  const copyBooking = async () => {
    if (!ride) return;
    try { await navigator.clipboard.writeText(ride._id); addToast('Booking ID copied.', 'success'); } catch { /* clipboard unavailable */ }
  };

  const cancelRide = async () => {
    if (!ride || !window.confirm('Cancel this ride? A cancellation fee may apply if your driver is already on the way.')) return;
    setCancelling(true);
    try {
      await api.patch(`/rides/${ride._id}/cancel`, { reason: 'Customer cancelled from live tracking' });
      addToast('Ride cancelled.', 'success');
      refresh();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Could not cancel this ride.', 'error');
    } finally { setCancelling(false); }
  };

  const triggerSos = async () => {
    if (!ride || !window.confirm('Send an emergency alert to Urban Commuto support? For immediate danger call 112.')) return;
    setSosBusy(true);
    try {
      const position = driverCoordinates ? { coordinates: driverCoordinates } : undefined;
      await api.post(`/rides/${ride._id}/sos`, position);
      addToast('Emergency alert sent. Support has your trip details.', 'success');
    } catch {
      addToast('Could not send the alert. Call 112 if you need immediate help.', 'error');
    } finally { setSosBusy(false); }
  };

  const submitRating = async (value: number) => {
    if (!ride) return;
    setRating(value);
    try {
      const response = await api.post<{ success?: boolean }>(`/customer/rides/${ride._id}/rate`, { rating: value });
      if (response.data?.success !== false) { setRatingSubmitted(true); addToast('Thanks for rating your driver.', 'success'); }
      else addToast('Could not save your rating.', 'error');
    } catch {
      addToast('Could not save your rating.', 'error');
    }
  };

  const mapStops = useMemo(() => (ride?.stops || []).map((stop) => ({ coordinates: stop.coordinates, address: stop.address })), [ride?.stops]);

  if (loading && !ride) return <div className="track-page track-page-state"><Loader size={26} className="spin" /><p>Loading your ride…</p></div>;
  if (error && !ride) return <div className="track-page track-page-state"><h1>Ride not found</h1><p>{error}</p><Link className="track-button secondary" href="/customer/my-trips">Back to my rides</Link></div>;
  if (!ride || !copy) return null;

  return <div className="track-page">
    <header className="track-topbar">
      <Link href="/customer/my-trips" className="track-icon-button" aria-label="Back to my rides"><ArrowLeft size={20} /></Link>
      <div className="track-topbar-copy"><strong>{copy.title}</strong><span><i className={connected ? 'online' : ''} />{connected ? 'Live tracking' : 'Reconnecting…'} · #{ride._id.slice(-6).toUpperCase()}</span></div>
      <button type="button" className="track-icon-button" onClick={refresh} aria-label="Refresh ride"><RefreshCw size={18} /></button>
    </header>

    <div className="track-map-wrap">
      <LiveRideMap
        driver={driverCoordinates ? { coordinates: driverCoordinates } : null}
        pickup={ride.pickupLocation}
        drop={ride.dropLocation}
        stops={mapStops}
        status={ride.status}
        onRouteInfo={setRouteInfo}
      />
      {isActive && driverCoordinates && <div className="track-map-badge"><Navigation size={14} /> {eta ? `${eta} min` : 'Live'} · {driverPosition?.distanceKm ?? routeInfo?.distanceKm ?? '—'} km</div>}
    </div>

    <main className="track-sheet">
      <div className="track-status">
        <div><span className={`track-status-dot status-${ride.status.toLowerCase()}`} /><span className="track-status-kicker">{ride.status.replaceAll('_', ' ')}</span></div>
        <h1>{copy.title}</h1>
        <p>{copy.detail}</p>
      </div>

      <ol className="track-timeline" aria-label="Trip progress">
        {STEPS.map((label, index) => <li key={label} className={index < currentStep ? 'done' : index === currentStep ? 'current' : ''}><span>{index < currentStep ? <Check size={12} /> : index + 1}</span><strong>{label}</strong></li>)}
      </ol>

      {driver && <section className="track-driver-card" aria-label="Your driver">
        <span className="track-driver-avatar">{driver.name?.[0] || 'D'}</span>
        <span className="track-driver-copy"><strong>{driver.name}</strong><small>{[driver.vehicleModel, driver.vehicleNumber].filter(Boolean).join(' · ') || 'Vehicle details pending'}</small></span>
        {driver.phone && <a className="track-round-action" href={`tel:${driver.phone}`} aria-label={`Call ${driver.name}`}><Phone size={18} /></a>}
      </section>}

      {ride.otp?.code && isActive && ride.status !== 'IN_PROGRESS' && <section className="track-otp"><span><small>YOUR RIDE OTP</small><strong>{ride.otp.code}</strong></span><p>Share this code with your driver to start the trip.</p></section>}

      <section className="track-route-card" aria-label="Trip route">
        <div><span className="track-route-marker pickup">A</span><span><small>Pickup</small><strong>{ride.pickupLocation.address}</strong></span></div>
        {ride.stops?.map((stop, index) => <div key={`${stop.address}-${index}`}><span className="track-route-marker stop">{index + 1}</span><span><small>Stop {index + 1}</small><strong>{stop.address}</strong></span></div>)}
        <div><span className="track-route-marker drop">B</span><span><small>Destination</small><strong>{ride.dropLocation.address}</strong></span></div>
      </section>

      <section className="track-fare-card" aria-label="Fare details">
        <span className="track-fare-icon"><IndianRupee size={19} /></span>
        <span><small>{ride.status === 'COMPLETED' ? 'Final fare' : 'Estimated fare'}{ride.fare?.details?.rideClassName ? ` · ${ride.fare.details.rideClassName}` : ''}</small><strong>₹{ride.fare?.final ?? ride.fare?.estimated ?? '—'}</strong></span>
        <span className="track-fare-meta">{ride.fare?.details?.distanceKm ?? routeInfo?.distanceKm ?? '—'} km<small>{ride.payment?.status === 'completed' || ride.flexySubscriptionId ? 'Paid' : 'Pay after ride'}</small></span>
      </section>

      {ride.status === 'COMPLETED' && !ride.isRated && <section className="track-rating-card">
        <h2>{ratingSubmitted ? 'Thanks for your feedback' : 'How was your ride?'}</h2>
        <p>{ratingSubmitted ? `You rated this trip ${rating} star${rating === 1 ? '' : 's'}.` : `Rate your experience with ${driver?.name || 'your driver'}.`}</p>
        {!ratingSubmitted && <div className="track-stars" role="group" aria-label="Rate your driver">{[1, 2, 3, 4, 5].map((value) => <button key={value} type="button" aria-label={`${value} star${value === 1 ? '' : 's'}`} onClick={() => submitRating(value)} onMouseEnter={() => setRating(value)} onMouseLeave={() => setRating(0)}><Star size={29} fill={rating >= value ? '#111' : 'none'} /></button>)}</div>}
      </section>}

      {ride.status === 'COMPLETED' && !ride.flexySubscriptionId && ride.payment?.status !== 'completed' && <section className="track-payment-card">
        <h2>Pay after your ride</h2>
        {qrUrl ? <><Image unoptimized src={qrUrl} width={210} height={210} alt={`UPI QR for ₹${ride.fare?.final}`} /><p>Scan with any UPI app to pay <strong>₹{ride.fare?.final}</strong> to {driver?.name}.</p><small>UPI: {driver?.upiId}</small></> : <p>Ask your driver for their UPI QR code to pay the final fare.</p>}
      </section>}

      {isActive && <section className="track-actions" aria-label="Trip actions">
        <button type="button" onClick={shareTrip}><Share2 size={18} /><span><strong>Share trip</strong><small>Send live status</small></span></button>
        <a href="tel:112"><Phone size={18} /><span><strong>Emergency</strong><small>Call 112</small></span></a>
        <button type="button" onClick={triggerSos} disabled={sosBusy}><ShieldAlert size={18} /><span><strong>{sosBusy ? 'Sending alert…' : 'Safety alert'}</strong><small>Notify support</small></span></button>
      </section>}

      <div className="track-footer-actions">
        <button type="button" className="track-button secondary" onClick={copyBooking}><Copy size={16} /> Copy booking ID</button>
        {canCancel && <button type="button" className="track-button danger" onClick={cancelRide} disabled={cancelling}>{cancelling ? 'Cancelling…' : 'Cancel ride'}</button>}
        {!isActive && <Link className="track-button primary" href="/customer/book-ride">Book another cab <ChevronRight size={17} /></Link>}
      </div>
    </main>
  </div>;
}