'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CommutePickupOtp } from '@/components/customer/PickupOtp';
import RouteMap from '@/components/shared/RouteMap';
import { type StopLike } from '@/lib/geo';
import { MapPin, User, Clock, ArrowLeft, Bus, Ticket, Loader, ChevronLeft, ChevronRight, AlertCircle, Navigation, ArrowRight } from 'lucide-react';
import { useCustomerTrips, useCustomerTrip } from '@/lib/hooks/useCustomerQueries';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import { useCustomerStore } from '@/stores/customerStore';
import { Car } from 'lucide-react';
import { useToastStore } from '@/stores/toastStore';

type CabRide = { _id: string; status: string; pickupIntent?: string; scheduledPickupAt?: string; requestedAt?: string; pickupLocation?: { address?: string }; dropLocation?: { address?: string }; fare?: { estimated?: number; final?: number; details?: { rideClassName?: string } } };

const STATUS_COLORS: Record<string, { bg: string; color: string }> = {
  SCHEDULED: { bg: '#DBEAFE', color: '#2563EB' },
  IN_PROGRESS: { bg: '#DCFCE7', color: '#16C15D' },
  COMPLETED: { bg: '#F1F5F9', color: '#64748B' },
  CANCELLED: { bg: '#FEE2E2', color: '#EF4444' },
};

const MANIFEST_STATUS_COLORS: Record<string, { bg: string; color: string; label: string }> = {
  PENDING: { bg: '#FEF3C7', color: '#B45309', label: 'Pickup pending' },
  BOARDED: { bg: '#DBEAFE', color: '#2563EB', label: 'On board' },
  DROPPED: { bg: '#DCFCE7', color: '#16C15D', label: 'Dropped off' },
  'NO_SHOW': { bg: '#FEE2E2', color: '#EF4444', label: 'No-show' },
};

const PAGE_SIZE = 10;

export default function CustomerMyTripsPage() {
  const [filter, setFilter] = useState('all');
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [cabPage, setCabPage] = useState(1);
  const [cancellingCabId, setCancellingCabId] = useState<string | null>(null);
  const isLoggedIn = useCustomerStore((state) => state.isLoggedIn);
  const addToast = useToastStore((state) => state.addToast);
  const { data: cabData, isLoading: cabLoading, isError: cabError, refetch: refetchCab } = useQuery({
    queryKey: ['customer', 'cab-rides', cabPage],
    queryFn: () => api.get<CabRide[]>(`/rides/my?page=${cabPage}&limit=${PAGE_SIZE}`),
    enabled: isLoggedIn,
    staleTime: 30_000,
  });

  const { data: tripsData, isLoading, isError, error } = useCustomerTrips(page, PAGE_SIZE);
  const { data: selectedTrip, isLoading: tripLoading } = useCustomerTrip(selectedTripId || '');

  const trips = tripsData?.data || [];
  const meta = tripsData?.meta;

  const filteredTrips =
    filter === 'all'
      ? trips
      : filter === 'upcoming'
        ? trips.filter((t) => t.status === 'SCHEDULED' || t.status === 'IN_PROGRESS')
        : trips.filter((t) => t.status === filter.toUpperCase());
  const cabRides = (cabData?.data || []).filter((ride) => filter === 'all'
    || (filter === 'upcoming' ? ['SCHEDULED', 'PENDING', 'ACCEPTED', 'DRIVER_ARRIVING', 'IN_PROGRESS'].includes(ride.status) : ride.status === 'COMPLETED'));
  const cancelCab = async (id: string) => {
    setCancellingCabId(id);
    try { await api.patch(`/rides/${id}/cancel`, { reason: 'Customer cancelled scheduled ride' }); await refetchCab(); addToast('Scheduled ride cancelled.', 'success'); }
    catch (error) { addToast(error instanceof Error ? error.message : 'Could not cancel this ride.', 'error'); }
    finally { setCancellingCabId(null); }
  };

  if (selectedTripId && selectedTrip) {
    const route = selectedTrip.routeId || {};
    const stops: StopLike[] = route.stops || [];
    const myEntry = selectedTrip.myEntry;
    const pickupSequence = myEntry?.pickupStop?.sequenceOrder ?? null;
    const dropSequence = myEntry?.dropStop?.sequenceOrder ?? null;
    const driver = selectedTrip.driverId;
    const manifestStatus = myEntry?.status ? MANIFEST_STATUS_COLORS[myEntry.status] : null;
    const tripStatus = STATUS_COLORS[selectedTrip.status || 'COMPLETED'] || STATUS_COLORS.COMPLETED;

    return (
      <div className="customer-secondary-page trip-detail-page">
        <button
          onClick={() => setSelectedTripId(null)}
          style={{
            background: 'none', border: 'none', color: '#14845b', fontWeight: 600,
            fontSize: '13px', cursor: 'pointer', marginBottom: '12px',
            display: 'inline-flex', alignItems: 'center', gap: '6px',
          }}
        >
          <ArrowLeft size={14} /> Back to trips
        </button>
        <h1 style={{ fontSize: '27px', fontWeight: 700, color: '#142d34', marginBottom: '16px', letterSpacing: '-.04em' }}>Trip details</h1>

        <div style={{ background: '#FFF', border: '1px solid #e1e7e9', borderRadius: '14px', padding: '20px', marginBottom: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <span style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>{route.name || 'Trip'}</span>
            <span style={{ padding: '4px 12px', borderRadius: '12px', fontSize: '10px', fontWeight: 600, background: tripStatus.bg, color: tripStatus.color }}>
              {selectedTrip.status}
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px', background: '#F0FDF4', borderRadius: '10px' }}>
              <MapPin size={14} color="#16C15D" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '10px', color: '#64748B' }}>Pickup</div>
                <div style={{ fontSize: '13px', fontWeight: 600, color: '#0F172A' }}>{myEntry?.pickupStop?.stopName || myEntry?.pickupLocation?.address || selectedTrip.pickupLocation?.address || route.startLocation || 'Pickup details pending'}</div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px', background: '#EFF6FF', borderRadius: '10px' }}>
              <MapPin size={14} color="#3B82F6" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '10px', color: '#64748B' }}>Drop</div>
                <div style={{ fontSize: '13px', fontWeight: 600, color: '#0F172A' }}>{myEntry?.dropStop?.stopName || myEntry?.dropLocation?.address || selectedTrip.dropLocation?.address || route.endLocation || 'Drop details pending'}</div>
              </div>
            </div>
            {manifestStatus && (
              <div style={{ padding: '8px 12px', background: manifestStatus.bg, borderRadius: '10px', fontSize: '12px', fontWeight: 600, color: manifestStatus.color }}>
                {manifestStatus.label}
              </div>
            )}
          </div>

          <CommutePickupOtp trip={selectedTrip} />

          <div style={{ marginBlock: '12px' }}>
            <RouteMap stops={stops} accentPickupSequence={pickupSequence} accentDropSequence={dropSequence} height={220} />
          </div>

          {driver && (
            <div style={{ padding: '10px', background: '#F8FAFC', borderRadius: '10px', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <User size={14} color="#64748B" />
                <div>
                  <div style={{ fontSize: '10px', color: '#64748B' }}>Driver</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#0F172A' }}>
                    {driver.name}{driver.vehicleNumber ? ` · ${driver.vehicleNumber}` : ''}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#64748B' }}>
            <Clock size={14} />
            {selectedTrip.tripDate
              ? new Date(selectedTrip.tripDate).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
              : '—'}
          </div>

          {/* Fare and Trip Details */}
          {selectedTrip.fare && (
            <div style={{ marginTop: '16px', padding: '12px', background: '#F8FAFC', borderRadius: '10px' }}>
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600, marginBottom: '8px' }}>FARE DETAILS</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span style={{ fontSize: '12px', color: '#64748B' }}>Estimated Fare</span>
                <span style={{ fontSize: '14px', fontWeight: 600, color: '#0F172A' }}>₹{selectedTrip.fare.estimated}</span>
              </div>
              {selectedTrip.fare.final && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '12px', color: '#64748B' }}>Final Fare</span>
                  <span style={{ fontSize: '16px', fontWeight: 700, color: '#16C15D' }}>₹{selectedTrip.fare.final}</span>
                </div>
              )}
              {selectedTrip.fare.details && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', fontSize: '11px', color: '#94A3B8' }}>
                    <span>Distance</span>
                    <span>{selectedTrip.fare.details.distanceKm} km</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: '#94A3B8' }}>
                    <span>Duration</span>
                    <span>{selectedTrip.fare.details.durationMinutes} min</span>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (tripLoading && selectedTripId) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '60px 0' }}>
        <Loader size={24} color="#16C15D" />
      </div>
    );
  }

  return (
    <div className="customer-secondary-page trips-page">
      <div className="trips-heading"><span className="home-section-kicker">YOUR JOURNEYS</span><h1>My Mobility</h1><p>Find your upcoming rides, passes and shuttle tickets.</p></div>
      <div className="trips-shortcuts"><Link href="/customer/shuttle/tickets"><Ticket size={19} /><span><strong>Shuttle tickets</strong><small>Seats and boarding QR</small></span><ChevronRight size={17} /></Link><Link href="/customer/subscription"><Bus size={19} /><span><strong>Commuto passes</strong><small>Your active commute</small></span><ChevronRight size={17} /></Link></div>
      <div className="trips-filter" role="tablist" aria-label="Filter trips">
        {['all', 'upcoming', 'completed'].map((item) => <button key={item} role="tab" aria-selected={filter === item} className={filter === item ? 'active' : ''} onClick={() => { setFilter(item); setPage(1); setCabPage(1); }}>{item.charAt(0).toUpperCase() + item.slice(1)}</button>)}
      </div>
      <section aria-label="Cab rides" style={{ marginTop: 20 }}><h2 style={{ fontSize: 19, marginBottom: 12 }}>Cab rides</h2>
        {cabLoading ? <p className="trips-empty">Loading cab rides…</p> : cabError ? <p className="trips-empty">Could not load cab rides.</p> : cabRides.length === 0 ? <p className="trips-empty">No cab rides in this view. <Link href="/customer/book-ride">Book a cab</Link></p> : <div className="trips-list">{cabRides.map((ride) => <div className="trip-row" key={ride._id}>
          <span className="trip-row-top"><strong><Car size={17} /> Cab service{ride.fare?.details?.rideClassName ? ` · ${ride.fare.details.rideClassName}` : ''}</strong><span className={`trip-status ${ride.status.toLowerCase()}`}>{ride.status.replaceAll('_', ' ')}</span></span>
          <span className="trip-route"><span className="trip-route-dot pickup" /><span>{ride.pickupLocation?.address || 'Pickup'}</span></span>
          <span className="trip-route"><span className="trip-route-dot drop" /><span>{ride.dropLocation?.address || 'Destination'}</span></span>
          <span className="trip-row-bottom"><span><Clock size={14} /> {new Date(ride.scheduledPickupAt || ride.requestedAt || 0).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span><span>{ride.fare?.final != null ? `₹${ride.fare.final} final` : ride.fare?.estimated != null ? `₹${ride.fare.estimated} estimate` : ''}</span></span>
          <Link href={`/customer/cab-rides/${ride._id}`} className="flow-inline-link" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 9 }}>View ride details</Link>
          {['PENDING', 'ACCEPTED', 'DRIVER_ARRIVING', 'IN_PROGRESS'].includes(ride.status) && <Link href={`/customer/track/${ride._id}`} className="trip-track-link"><Navigation size={15} /> Track live <ArrowRight size={15} /></Link>}
          {ride.status === 'SCHEDULED' && <button type="button" className="flow-secondary" style={{ marginTop: 10, minHeight: 36 }} disabled={cancellingCabId === ride._id} onClick={() => cancelCab(ride._id)}>{cancellingCabId === ride._id ? 'Cancelling…' : 'Cancel scheduled ride'}</button>}
        </div>)}</div>}
        {cabData?.meta && cabData.meta.totalPages > 1 && <div className="flow-actions"><button type="button" className="flow-secondary" disabled={cabPage <= 1} onClick={() => setCabPage((value) => value - 1)}>Previous</button><span style={{ alignSelf: 'center' }}>Page {cabPage} of {cabData.meta.totalPages}</span><button type="button" className="flow-secondary" disabled={cabPage >= cabData.meta.totalPages} onClick={() => setCabPage((value) => value + 1)}>Next</button></div>}
      </section>
      <h2 style={{ fontSize: 19, margin: '28px 0 12px' }}>Commuto journeys</h2>
      {isLoading ? <p className="trips-empty">Loading journeys…</p> : isError ? <p className="trips-empty"><AlertCircle size={16} /> {error instanceof Error ? error.message : 'Could not load journeys.'}</p> : filteredTrips.length === 0 ? <p className="trips-empty">No journeys in this view yet.</p> : <>
        <div className="trips-list">
          {filteredTrips.map((trip, index) => {
            const date = trip.tripDate || trip.serviceDate;
            const pickupName = trip.myEntry?.pickupStop?.stopName || trip.myEntry?.pickupLocation?.address || trip.pickupLocation?.address || trip.routeId?.startLocation || trip.pickup || 'Pickup details pending';
            const dropName = trip.myEntry?.dropStop?.stopName || trip.myEntry?.dropLocation?.address || trip.dropLocation?.address || trip.routeId?.endLocation || trip.drop || 'Drop details pending';
            return <button type="button" className="trip-row" key={trip._id || index} onClick={() => setSelectedTripId(trip._id)}>
              <span className="trip-row-top"><strong><Bus size={17} /> {trip.routeId?.name || trip.routeName || 'Office commute'}</strong><span className={`trip-status ${trip.status?.toLowerCase() || 'scheduled'}`}>{trip.status?.replaceAll('_', ' ') || 'Scheduled'}</span></span>
              <span className="trip-route"><span className="trip-route-dot pickup" /><span>{pickupName}</span></span>
              <span className="trip-route"><span className="trip-route-dot drop" /><span>{dropName}</span></span>
              <span className="trip-row-bottom"><span><Clock size={14} /> {date ? new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Date pending'}</span>{trip.driverId?.name && <span><User size={14} /> {trip.driverId.name}</span>}</span>
            </button>;
          })}
        </div>
          {/* Pagination */}
          {meta && meta.totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '12px', padding: '16px 0' }}>
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                style={{
                  display: 'flex', alignItems: 'center', gap: '4px', padding: '8px 14px',
                  background: page <= 1 ? '#F1F5F9' : '#14845b', color: page <= 1 ? '#94A3B8' : '#FFF',
                  border: 'none', borderRadius: '10px', fontSize: '12px', fontWeight: 600,
                  cursor: page <= 1 ? 'not-allowed' : 'pointer',
                }}
              >
                <ChevronLeft size={14} /> Prev
              </button>
              <span style={{ fontSize: '12px', color: '#64748B', fontWeight: 600 }}>
                Page {meta.page} of {meta.totalPages}
              </span>
              <button
                onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
                disabled={page >= meta.totalPages}
                style={{
                  display: 'flex', alignItems: 'center', gap: '4px', padding: '8px 14px',
                  background: page >= meta.totalPages ? '#F1F5F9' : '#14845b',
                  color: page >= meta.totalPages ? '#94A3B8' : '#FFF',
                  border: 'none', borderRadius: '10px', fontSize: '12px', fontWeight: 600,
                  cursor: page >= meta.totalPages ? 'not-allowed' : 'pointer',
                }}
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          )}
        </>}
    </div>
  );
}
