'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Navigation, CheckCircle2, MapPin, Users } from 'lucide-react';
import { useDriverTrips, useDriverTrip, useStartTrip, useCompleteTrip, useUpdateManifest } from '@/lib/hooks/useDriverQueries';
import TripManifestMap from '@/components/shared/TripManifestMap';
import { getTripPhase, stopDisplayName, toLatLng, type ManifestEntry } from '@/lib/geo';

const statusText = (entry: ManifestEntry) => entry.canonicalStatus === 'DRIVER_ARRIVED' ? 'Reached · waiting for OTP' : entry.canonicalStatus === 'OTP_VERIFIED' ? 'OTP verified' : ({ PENDING: 'Waiting for pickup', BOARDED: 'On board', DROPPED: 'Dropped off', NO_SHOW: 'No-show' }[entry.status]);

export default function DriverCurrentTripPage() {
  const [otp, setOtp] = useState('');
  const [confirmNoShow, setConfirmNoShow] = useState(false);
  const trips = useDriverTrips(1, 50);
  const list = trips.data?.data || [];
  const selected = list.find((trip) => trip.type !== 'RIDE' && trip.status === 'IN_PROGRESS')
    || list.find((trip) => trip.type !== 'RIDE' && ['SCHEDULED', 'ACCEPTED'].includes(trip.status));
  const detail = useDriverTrip(selected?._id || '');
  const trip = detail.data || selected;
  const start = useStartTrip();
  const complete = useCompleteTrip();
  const update = useUpdateManifest();
  const busy = start.isPending || complete.isPending || update.isPending;
  const error = start.error || complete.error || update.error;
  const manifest: ManifestEntry[] = trip?.manifest || [];
  const phase = getTripPhase(manifest);
  const ordered = manifest.map((entry, index) => ({ entry, order: (phase === 'PICKUP' ? entry.pickupStop : entry.dropStop)?.sequenceOrder ?? index + 1 }))
    .filter(({ entry }) => entry.status === (phase === 'PICKUP' ? 'PENDING' : 'BOARDED')).sort((a, b) => a.order - b.order);
  const next = ordered[0]?.entry;
  const stop = phase === 'PICKUP' ? next?.pickupStop : next?.dropStop;
  const coordinates = toLatLng(stop);
  const customerId = typeof next?.customer === 'string' ? next.customer : next?.customer?._id;
  const name = typeof next?.customer === 'object' ? next.customer?.name : null;
  const active = trip?.status === 'IN_PROGRESS';
  const stops = manifest.map((entry) => phase === 'PICKUP' ? entry.pickupStop : entry.dropStop).filter((value) => value != null);
  const done = manifest.filter((entry) => ['DROPPED', 'NO_SHOW'].includes(entry.status)).length;
  const act = (action: 'arrive' | 'verify-otp' | 'board' | 'drop' | 'no-show') => {
    if (!trip || !customerId) return;
    update.mutate({ tripId: trip._id, customerId, action, ...(action === 'verify-otp' ? { otp } : {}) }, {
      onSuccess: () => { setOtp(''); setConfirmNoShow(false); },
    });
  };

  return <div className="trip-guide">
    <header className="trip-guide-heading"><div><h1>Current trip</h1><p>Reach the customer, verify their OTP, then continue.</p></div><Link className="trip-button secondary" href="/driver/ride-queue">Cab ride queue</Link></header>
    {trips.isLoading ? <div className="trip-panel" role="status">Loading your trip…</div> : trips.isError ? <div className="trip-panel" role="alert"><p>Could not load your trips.</p><button className="trip-button" onClick={() => trips.refetch()}>Try again</button></div> : !trip ? <div className="trip-panel trip-empty"><MapPin size={32} /><h2>No active commute</h2><p>Your next assigned trip will appear here. Accepted cabs are in the ride queue.</p><Link className="trip-button" href="/driver/assigned-trips">View assigned trips</Link></div> : <>
      {error && <div className="trip-error" role="alert">{error.message || 'Unable to update this trip. Please try again.'}</div>}
      {detail.isError && <div className="trip-error" role="alert">Live trip details could not refresh. <button onClick={() => detail.refetch()}>Retry</button></div>}
      <div className="trip-guide-grid">
        <section className="trip-panel trip-current" aria-labelledby="next-stop-title">
          <div className="trip-panel-top"><span className="trip-eyebrow">{phase === 'DONE' ? 'ROUTE FINISHED' : `NEXT ${phase === 'PICKUP' ? 'PICKUP' : 'DROP-OFF'}`}</span><span className="trip-status">{active ? 'Trip in progress' : 'Ready to start'}</span></div>
          <h2 id="next-stop-title">{phase === 'DONE' ? 'All stops resolved' : name || 'Customer pickup'}</h2>
          <p className="trip-address">{phase === 'DONE' ? 'You can now complete this trip.' : stopDisplayName(stop)}</p>
          <div className="trip-steps" aria-label="Pickup progress">{['Reach pickup', 'Verify OTP', 'Board & continue'].map((label, index) => <span key={label} className={phase === 'PICKUP' && index === (next?.canonicalStatus === 'OTP_VERIFIED' ? 2 : next?.canonicalStatus === 'DRIVER_ARRIVED' ? 1 : 0) ? 'current' : ''}>{index + 1}. {label}</span>)}</div>
          <TripManifestMap stops={stops} manifest={manifest} phase={phase} height={280} />
          {coordinates && phase !== 'DONE' && <a className="trip-button secondary" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${coordinates.lat},${coordinates.lng}&travelmode=driving`}><Navigation size={18} />Navigate to this {phase === 'PICKUP' ? 'pickup' : 'drop-off'}</a>}
          {!active && <button className="trip-button" disabled={busy || detail.isError} onClick={() => start.mutate(trip._id)}>Start pickup route</button>}
          {active && next && !detail.isError && <div className="trip-next-action">
            {phase === 'PICKUP' && !['DRIVER_ARRIVED', 'OTP_VERIFIED', 'PENDING'].includes(next.canonicalStatus || '') && <button className="trip-button" disabled={busy} onClick={() => act('arrive')}>Reached customer</button>}
            {phase === 'PICKUP' && next.canonicalStatus === 'DRIVER_ARRIVED' && <form onSubmit={(event) => { event.preventDefault(); act('verify-otp'); }}><label htmlFor="pickup-otp">Customer pickup OTP</label><p>Ask this customer for their code when they are ready to board.</p><div className="trip-otp-row"><input id="pickup-otp" inputMode="numeric" autoComplete="off" pattern="[0-9]{4,6}" minLength={4} maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))} placeholder="Enter OTP" required /><button className="trip-button" disabled={busy || otp.length < 4}>Verify OTP</button></div></form>}
            {phase === 'PICKUP' && next.canonicalStatus === 'OTP_VERIFIED' && <button className="trip-button" disabled={busy} onClick={() => act('board')}>Confirm boarding & continue</button>}
            {phase === 'PICKUP' && next.canonicalStatus === 'PENDING' && <Link className="trip-button" href="/driver/scan">Scan boarding QR</Link>}
            {phase === 'DROP' && <button className="trip-button" disabled={busy} onClick={() => act('drop')}>Confirm customer dropped off</button>}
            {phase === 'PICKUP' && ['DRIVER_ARRIVED', 'OTP_VERIFIED'].includes(next.canonicalStatus || '') && (confirmNoShow ? <div className="trip-no-show"><p>Confirm this customer is absent at the pickup. This will skip their ride.</p><button className="trip-button secondary" disabled={busy} onClick={() => setConfirmNoShow(false)}>Keep waiting</button><button className="trip-button danger" disabled={busy} onClick={() => act('no-show')}>Confirm no-show</button></div> : <button className="trip-text-button" disabled={busy} onClick={() => setConfirmNoShow(true)}>Customer hasn’t arrived</button>)}
          </div>}
          {active && phase === 'DONE' && <button className="trip-button" disabled={busy || detail.isError} onClick={() => complete.mutate(trip._id)}><CheckCircle2 size={18} />Complete trip</button>}
          {busy && <p role="status">Saving trip progress…</p>}
        </section>
        <aside className="trip-panel"><div className="trip-panel-top"><h2><Users size={18} /> Your passengers</h2><span>{done}/{manifest.length} resolved</span></div><p className="trip-route-name">{trip.route?.name || trip.routeId?.name || trip.areaId?.name || 'Office commute'} · #{trip._id.slice(-6).toUpperCase()}</p><ol className="trip-passenger-list">{manifest.map((entry, index) => <li key={typeof entry.customer === 'string' ? entry.customer : entry.customer?._id || index} aria-current={entry === next ? 'step' : undefined}><span className="trip-passenger-number">{index + 1}</span><div><strong>{typeof entry.customer === 'object' ? entry.customer?.name || 'Customer' : 'Customer'}</strong><p>{stopDisplayName(entry.pickupStop)}</p><span className="trip-passenger-status">{statusText(entry)}</span></div></li>)}</ol><p className="trip-help">Drop-off navigation opens after all customers have boarded or been marked as no-show.</p></aside>
      </div>
    </>}
  </div>;
}
