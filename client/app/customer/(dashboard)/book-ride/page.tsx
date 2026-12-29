'use client';

import { PickupOtp } from '@/components/customer/PickupOtp';
import { useState, useCallback, useMemo, useEffect } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import Image from 'next/image';
import BookingCalendar, { dateKey, type CalendarPattern } from '@/components/customer/BookingCalendar';
import { CustomerAction, CustomerSurface } from '@/components/customer/CustomerPrimitives';
import { useRideBooking } from '@/lib/hooks/useRideBooking';
import { useToastStore } from '@/stores/toastStore';
import LocationSelector from '../profile/LocationSelector';
import LiveRideMap from '@/components/shared/LiveRideMap';
import { api } from '@/lib/api/client';
import QRCode from 'qrcode';
import { RIDE_CLASSES, fareForClass, type RideClassKey } from '@/lib/rideClasses';
import { Car, MapPin, Loader, Phone, ShieldAlert, Plus, Trash2, Navigation, Clock, CalendarDays, Star, IndianRupee, CheckCircle2, ArrowRight, ArrowLeft, CreditCard, RefreshCw, Copy, CalendarCheck2 } from 'lucide-react';

interface SelectedLocation {
  address: string;
  coordinates: [number, number];
}

function conciseAddress(address?: string) {
  if (!address) return '';
  const parts = address.split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length <= 3) return address;
  const city = parts.find((part) => /^(Bengaluru|Bangalore)$/i.test(part));
  return [...parts.slice(0, 2), ...(city && !parts.slice(0, 2).includes(city) ? [city] : [])].join(', ');
}

const CabMapPreview = dynamic(() => import('@/components/customer/CabMapPreview'), { ssr: false });

// Client-side fare estimation (mirrors backend logic)
const FARE_CONFIG = {
  baseFare: 25,
  perKmRate: 12,
  perMinuteRate: 1.5,
  minimumFare: 40,
  nightMultiplier: 1.25,
};

const toRad = (deg: number) => (deg * Math.PI) / 180;
const haversineKm = (a: [number, number], b: [number, number]) => {
  const R = 6371;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

const getSpeed = (hour: number) => {
  if ((hour >= 8 && hour < 10) || (hour >= 18 && hour < 21)) return 15;
  if (hour >= 23 || hour < 6) return 30;
  return 20;
};

function estimateFare(pickup: SelectedLocation, drop: SelectedLocation, stops: SelectedLocation[], at = new Date()) {
  let distance = 0;
  let prev = pickup.coordinates;
  for (const point of [...stops, drop]) {
    distance += haversineKm(prev, point.coordinates);
    prev = point.coordinates;
  }
  const hour = at.getHours();
  const speed = getSpeed(hour);
  const minutes = Math.max(1, Math.round((distance / speed) * 60));
  let fare = FARE_CONFIG.baseFare + distance * FARE_CONFIG.perKmRate + minutes * FARE_CONFIG.perMinuteRate;
  const isNight = hour >= 22 || hour < 5;
  if (isNight) fare *= FARE_CONFIG.nightMultiplier;
  return {
    estimated: Math.max(FARE_CONFIG.minimumFare, Math.round(fare)),
    distanceKm: Math.round(distance * 100) / 100,
    durationMinutes: minutes,
    isNight,
  };
}

export default function BookRidePage() {
  const { activeRide, isConnected, isSearching, requestRide, cancelRide, rateRide } = useRideBooking();

  const addToast = useToastStore((s) => s.addToast);

  const [pickup, setPickup] = useState<SelectedLocation | null>(null);
  const [drop, setDrop] = useState<SelectedLocation | null>(null);
  const [stops, setStops] = useState<(SelectedLocation | null)[]>([]);
  const [pickupIntent, setPickupIntent] = useState<'IMMEDIATE' | 'SCHEDULED'>('SCHEDULED');
  const [rideClass, setRideClass] = useState<RideClassKey>('GO');
  const [scheduleDates, setScheduleDates] = useState<string[]>(() => [dateKey(new Date(Date.now() + 86400000))]);
  const [clock, setClock] = useState(() => Date.now());
  const [scheduleTime, setScheduleTime] = useState('09:00');
  const [returnTime, setReturnTime] = useState('17:00');
  const [sameTimeForAll, setSameTimeForAll] = useState(true);
  const [dateTimes, setDateTimes] = useState<Record<string, { pickup: string; returning: string }>>({});
  const [schedulePattern, setSchedulePattern] = useState<CalendarPattern>('single');
  const [roundTrip, setRoundTrip] = useState(true);
  const [scheduling, setScheduling] = useState(false);
  const [scheduledResult, setScheduledResult] = useState<{ ids: string[]; count: number } | null>(null);
  const [locationPicker, setLocationPicker] = useState<'pickup' | 'drop' | number | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelInput, setShowCancelInput] = useState(false);
  const [userRating, setUserRating] = useState(0);
  const [ratingHover, setRatingHover] = useState(0);
  const [ratingSubmitted, setRatingSubmitted] = useState(false);
  const [lastCompletedRideId, setLastCompletedRideId] = useState<string | null>(null);
  const [settlementQr, setSettlementQr] = useState('');
  const [settlementUpi, setSettlementUpi] = useState('');
  const [passRide, setPassRide] = useState(false);
  const [stage, setStage] = useState(0);
  const [preferences, setPreferences] = useState({ extraLuggage: false, childSeat: false, womenDriver: false, driverLanguage: '', note: '', paymentIntent: 'ON_RIDE' as 'ON_RIDE' | 'ONLINE_AFTER_RIDE' });
  const CAB_STAGES = pickupIntent === 'SCHEDULED' ? ['Select date & time', 'Details', 'Confirm'] : ['Route', 'Ride', 'Review'];

  // Emergency mode state from URL params
  const [isEmergencyMode, setIsEmergencyMode] = useState(false);
  const [emergencyReason, setEmergencyReason] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    api.get<{ pickupLocation?: SelectedLocation; dropLocation?: SelectedLocation }>('/customer/profile').then((res) => {
      if (res.data.pickupLocation?.coordinates?.some((n) => n !== 0)) setPickup((previous) => previous || res.data.pickupLocation!);
      if (res.data.dropLocation?.coordinates?.some((n) => n !== 0)) setDrop((previous) => previous || res.data.dropLocation!);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const emergency = params.get('mode') === 'emergency' || params.get('emergency') === 'true';
      if (params.get('mode') === 'now' || emergency) {
        const timer = window.setTimeout(() => {
          setPickupIntent('IMMEDIATE');
          if (!emergency) return;
          setIsEmergencyMode(true);
          setEmergencyReason(params.get('reason'));
        }, 0);
        return () => window.clearTimeout(timer);
      }
    }
  }, []);

  // Reset rating state when ride changes
  useEffect(() => {
    if (!activeRide || activeRide.status !== 'COMPLETED') return;
    if (lastCompletedRideId === activeRide._id) return;
    const timer = window.setTimeout(() => {
      setLastCompletedRideId(activeRide._id);
      setUserRating(0);
      setRatingSubmitted(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeRide, lastCompletedRideId]);

  useEffect(() => {
    if (!activeRide || activeRide.status !== 'COMPLETED') return;
    let cancelled = false;
    api.get<{ acceptedDriverId?: { name?: string; upiId?: string }; fare?: { final?: number }; flexySubscriptionId?: string }>(`/rides/${activeRide._id}`).then(async (res) => {
      if (cancelled) return;
      const ride = res.data;
      setPassRide(Boolean(ride.flexySubscriptionId));
      const upi = ride.acceptedDriverId?.upiId || '';
      const amount = ride.fare?.final ?? activeRide.completedFare ?? 0;
      setSettlementUpi(upi);
      if (upi && amount > 0 && !ride.flexySubscriptionId) {
        const url = new URL('upi://pay');
        url.searchParams.set('pa', upi);
        url.searchParams.set('pn', ride.acceptedDriverId?.name || 'Urban Commuto driver');
        url.searchParams.set('am', String(amount));
        url.searchParams.set('cu', 'INR');
        url.searchParams.set('tn', `Urban Commuto cab ${activeRide._id.slice(-6)}`);
        const qr = await QRCode.toDataURL(url.toString(), { width: 240, margin: 1 });
        if (!cancelled) setSettlementQr(qr);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [activeRide]);

  const validStops = useMemo(
    () => stops.filter((s): s is SelectedLocation => s !== null),
    [stops]
  );
  const timesFor = (date: string) => sameTimeForAll ? { pickup: scheduleTime, returning: returnTime } : (dateTimes[date] || { pickup: scheduleTime, returning: returnTime });
  const scheduledPickupAt = scheduleDates[0] ? `${scheduleDates[0]}T${timesFor(scheduleDates[0]).pickup}:00` : '';
  const scheduleIssue = scheduleDates.length === 0 ? 'Select a travel date on the calendar.'
    : scheduleDates.length > 30 ? 'Choose no more than 30 dates.'
    : schedulePattern === 'range' && scheduleDates.length < 2 ? 'Select the last day of your date range.'
    : scheduleDates.some((date) => new Date(`${date}T${timesFor(date).pickup}:00`).getTime() < clock + 15 * 60 * 1000)
      ? 'Choose a pickup time at least 15 minutes from now, or select a later date.'
      : roundTrip && scheduleDates.some((date) => timesFor(date).returning <= timesFor(date).pickup)
        ? 'Return time must be later than pickup time. You can also choose One way.' : '';
  const scheduleValid = !scheduleIssue;

  const handleScheduleDatesChange = (dates: string[]) => {
    setScheduleDates(dates);
    if (dates.length <= 1) setSameTimeForAll(true);
    if (!dates.includes(dateKey(new Date(clock)))) return;
    const earliest = new Date(clock + 15 * 60 * 1000);
    earliest.setMinutes(Math.ceil(earliest.getMinutes() / 15) * 15, 0, 0);
    if (dateKey(earliest) !== dateKey(new Date(clock))) return;
    const nextPickup = `${String(earliest.getHours()).padStart(2, '0')}:${String(earliest.getMinutes()).padStart(2, '0')}`;
    if (scheduleTime < nextPickup) {
      setScheduleTime(nextPickup);
      if (returnTime <= nextPickup) setReturnTime('23:59');
    }
  };

  const handleScheduleRides = async () => {
    if (!pickup || !drop || !scheduleValid || scheduling) return;
    setScheduling(true);
    try {
      const result = await api.post<{ ids: string[]; count: number }>('/rides/schedule', {
        pickup, drop,
        rideClass,
        stops: validStops.map((stop, index) => ({ ...stop, sequenceOrder: index + 1 })),
        slots: scheduleDates.map((date) => ({
          pickupAt: new Date(`${date}T${timesFor(date).pickup}:00`).toISOString(),
          ...(roundTrip ? { returnAt: new Date(`${date}T${timesFor(date).returning}:00`).toISOString() } : {}),
        })),
        preferences,
      });
      setScheduledResult(result.data);
      addToast(`${result.data.count} ride${result.data.count === 1 ? '' : 's'} scheduled.`, 'success');
    } catch (error) {
      addToast(error instanceof Error ? error.message : 'Could not schedule your ride.', 'error');
    } finally { setScheduling(false); }
  };

  // Client-side fare estimate (shown before booking)
  const previewEstimate = useMemo(() => {
    if (!pickup || !drop) return null;
    const pickupTime = pickupIntent === 'SCHEDULED' && scheduledPickupAt ? new Date(scheduledPickupAt) : new Date();
    return estimateFare(pickup, drop, validStops, pickupTime);
  }, [pickup, drop, validStops, pickupIntent, scheduledPickupAt]);

  const handleLocationSelect = useCallback((location: SelectedLocation) => {
    if (locationPicker === 'pickup') setPickup(location);
    else if (locationPicker === 'drop') setDrop(location);
    else if (typeof locationPicker === 'number') {
      setStops((prev) => {
        const next = [...prev];
        next[locationPicker] = location;
        return next;
      });
    }
    setLocationPicker(null);
  }, [locationPicker]);

  const addStop = () => { if (stops.length < 3) setStops((prev) => [...prev, null]); };
  const removeStop = (index: number) => setStops((prev) => prev.filter((_, i) => i !== index));

  const handleRequestRide = () => {
    if (!pickup || !drop) return;
    if (pickupIntent === 'SCHEDULED' && !scheduledPickupAt) {
      addToast('Choose a future pickup time for your scheduled ride.', 'error');
      return;
    }
    const mappedStops = validStops.map((s, i) => ({ address: s.address, coordinates: s.coordinates, sequenceOrder: i + 1 }));
    requestRide(
      pickup,
      drop,
      mappedStops.length > 0 ? mappedStops : undefined,
      {
        pickupIntent,
        scheduledPickupAt: pickupIntent === 'SCHEDULED'
          ? new Date(scheduledPickupAt).toISOString()
          : undefined,
        rideClass,
        preferences,
      },
    );
  };

  const handleCancelRide = () => {
    if (!activeRide) return;
    cancelRide(activeRide._id, cancelReason || undefined);
    setShowCancelInput(false);
    setCancelReason('');
    // Show cancellation fee warning if driver was assigned
    if (activeRide.acceptedDriverId) {
      addToast('Ride cancelled. Cancellation fee may apply.', 'warning');
    }
  };

  const handleRate = async () => {
    if (!activeRide || userRating === 0) return;
    const ok = await rateRide(activeRide._id, userRating);
    if (ok) setRatingSubmitted(true);
  };

  // Determine if we should show the post-ride rating panel
  const showRatingPanel = activeRide && activeRide.status === 'COMPLETED' && !ratingSubmitted;
  const showRatingDone = activeRide && activeRide.status === 'COMPLETED' && ratingSubmitted;

  const isActiveStatus = (s: string) => ['PENDING', 'ACCEPTED', 'DRIVER_ARRIVING', 'IN_PROGRESS', 'COMPLETED'].includes(s);
  const hasActiveRide = activeRide && isActiveStatus(activeRide.status);

  return (
    <div className="flow-page cab-page">
      <header className="cab-reference-hero">
        <Link className="cab-reference-back" href="/customer/dashboard" aria-label="Back to home"><ArrowLeft size={42} strokeWidth={2} /></Link>
        <Link className="cab-reference-logo" href="/customer/dashboard" aria-label="Urban Commuto home"><span aria-hidden="true" /></Link>
        <div className="cab-reference-heading">
          <h1>Book a Vehicle</h1>
          <p>{pickupIntent === 'SCHEDULED' && !isEmergencyMode ? 'Select travel date, time and schedule' : 'Choose your route and request a cab now'}</p>
        </div>
        <div className="cab-reference-art" aria-hidden="true" />
      </header>


      {/* ============ Post-Ride: Rating Panel ============ */}
      {showRatingPanel && (
        <div style={{ background: '#FFF', borderRadius: '14px', padding: '16px', boxShadow: '0 1px 4px rgba(0,0,0,0.05)', marginBottom: '16px' }}>
          {/* Ride summary */}
          <div style={{ textAlign: 'center', marginBottom: '16px' }}>
            <div style={{
              width: '56px', height: '56px', borderRadius: '50%', background: '#DCFCE7',
              display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px',
            }}>
              <CheckCircle2 size={28} color="#16C15D" />
            </div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>Ride Completed!</div>
            <div style={{ fontSize: '11px', color: '#64748B', marginTop: '4px' }}>You have reached your destination</div>
          </div>

          {/* Final fare + duration */}
          <div style={{
            display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '16px',
          }}>
            <div style={{ background: '#F8FAFC', borderRadius: '10px', padding: '12px', textAlign: 'center' }}>
              <div style={{ fontSize: '10px', color: '#64748B', fontWeight: 600 }}>FINAL FARE</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#16C15D', marginTop: '4px' }}>
                ₹{activeRide.completedFare ?? activeRide.fareEstimate ?? '--'}
              </div>
            </div>
            <div style={{ background: '#F8FAFC', borderRadius: '10px', padding: '12px', textAlign: 'center' }}>
              <div style={{ fontSize: '10px', color: '#64748B', fontWeight: 600 }}>DURATION</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#2563EB', marginTop: '4px' }}>
                {activeRide.rideDurationMinutes || '--'}<span style={{ fontSize: '12px', marginLeft: '2px' }}>min</span>
              </div>
            </div>
          </div>

          {passRide ? <div className="flow-status" style={{ marginBottom: 16 }}>This ride used one trip from your Flexy pass. No payment is due.</div> : <div className="flow-status" style={{ marginBottom: 16, textAlign: 'center' }}><strong>Pay the final fare after your ride</strong>{settlementQr ? <><p style={{ margin: '8px 0' }}>Scan this UPI QR to pay your driver ₹{activeRide.completedFare ?? activeRide.fareEstimate}.</p><Image unoptimized src={settlementQr} alt="UPI QR code for final cab fare" width={220} height={220} style={{ display: 'block', margin: '12px auto' }} /><p>UPI: {settlementUpi}</p></> : <p style={{ marginTop: 8 }}>Ask your driver for their UPI QR code to pay the final amount.</p>}</div>}

          {/* Fare breakdown */}
          {activeRide.fareBreakdown && (
            <details style={{ marginBottom: '16px', fontSize: '11px', color: '#475569' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#0F172A', marginBottom: '8px' }}>View fare breakdown</summary>
              <div style={{ background: '#F8FAFC', borderRadius: '8px', padding: '10px', marginTop: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                  <span>Base fare</span><span>₹{activeRide.fareBreakdown.baseFare}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                  <span>Distance ({activeRide.tripDistance || 0} km)</span><span>₹{activeRide.fareBreakdown.distanceCharge}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                  <span>Time ({activeRide.tripDuration || 0} min)</span><span>₹{activeRide.fareBreakdown.timeCharge}</span>
                </div>
                {activeRide.fareBreakdown.nightCharge > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', color: '#7C3AED' }}>
                    <span>Night charge</span><span>₹{activeRide.fareBreakdown.nightCharge}</span>
                  </div>
                )}
                {activeRide.fareBreakdown.surgeCharge > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', color: '#EA580C' }}>
                    <span>Surge charge</span><span>₹{activeRide.fareBreakdown.surgeCharge}</span>
                  </div>
                )}
              </div>
            </details>
          )}

          {/* Rating */}
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#0F172A', marginBottom: '10px' }}>Rate your driver</div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '6px', marginBottom: '12px' }}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  onClick={() => setUserRating(n)}
                  onMouseEnter={() => setRatingHover(n)}
                  onMouseLeave={() => setRatingHover(0)}
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer', padding: '4px',
                    transform: (ratingHover || userRating) >= n ? 'scale(1.2)' : 'scale(1)',
                    transition: 'transform 0.15s',
                  }}
                >
                  <Star
                    size={28}
                    fill={(ratingHover || userRating) >= n ? '#F59E0B' : 'none'}
                    color={(ratingHover || userRating) >= n ? '#F59E0B' : '#CBD5E1'}
                  />
                </button>
              ))}
            </div>
            <button
              onClick={handleRate}
              disabled={userRating === 0}
              style={{
                width: '100%', padding: '12px', borderRadius: '10px', border: 'none',
                background: userRating > 0 ? '#16C15D' : '#CBD5E1', color: '#FFF',
                fontSize: '13px', fontWeight: 700, cursor: userRating > 0 ? 'pointer' : 'not-allowed',
              }}
            >
              Submit Rating
            </button>
          </div>
        </div>
      )}

      {showRatingDone && (
        <div style={{ background: '#FFF', borderRadius: '14px', padding: '24px', boxShadow: '0 1px 4px rgba(0,0,0,0.05)', marginBottom: '16px', textAlign: 'center' }}>
          <div style={{
            width: '56px', height: '56px', borderRadius: '50%', background: '#DCFCE7',
            display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px',
          }}>
            <CheckCircle2 size={28} color="#16C15D" />
          </div>
          <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>Thanks for your feedback!</div>
          <div style={{ fontSize: '11px', color: '#64748B', marginTop: '6px' }}>
            You rated {userRating} star{userRating !== 1 ? 's' : ''}
          </div>
          <div style={{ fontSize: '13px', fontWeight: 700, color: '#16C15D', marginTop: '10px' }}>
            Final fare: ₹{activeRide?.completedFare ?? activeRide?.fareEstimate}
          </div>
        </div>
      )}

      {/* ============ Active Ride Status Panel ============ */}
      {hasActiveRide && activeRide.status !== 'COMPLETED' && (
        <div style={{ background: '#FFF', borderRadius: '14px', padding: '16px', boxShadow: '0 1px 4px rgba(0,0,0,0.05)', marginBottom: '16px' }}>

          {activeRide.status === 'SCHEDULED' && <div className="flow-success"><span className="flow-success-icon"><CheckCircle2 size={31} /></span><h2>Ride scheduled</h2><p className="flow-muted">Your request is confirmed for {activeRide.scheduledPickupAt ? new Date(activeRide.scheduledPickupAt).toLocaleString('en-IN') : 'your selected time'}. A driver will be matched closer to pickup.</p><p className="flow-ticket-code">Booking ID: {activeRide._id}</p></div>}

          {/* PENDING: Searching */}
          {isSearching && (
            <div style={{ textAlign: 'center', padding: '20px 0' }}>
              <div style={{
                width: '48px', height: '48px', borderRadius: '50%', background: '#F0FDF4',
                display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px',
                animation: 'pulse 1.5s ease-in-out infinite',
              }}>
                <Loader size={24} color="#16C15D" />
              </div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>Searching for drivers...</div>
              <div style={{ fontSize: '11px', color: '#64748B', marginTop: '4px' }}>This may take a moment</div>

              {/* Server-confirmed fare estimate */}
              {activeRide.fareEstimate && (
                <div style={{
                  marginTop: '16px', background: '#F0FDF4', borderRadius: '10px', padding: '12px',
                  border: '1px solid #BBF7D0',
                }}>
                  <div style={{ fontSize: '10px', fontWeight: 700, color: '#166534', letterSpacing: '0.5px' }}>ESTIMATED FARE</div>
                  <div style={{ fontSize: '26px', fontWeight: 800, color: '#16C15D', marginTop: '4px' }}>
                    ₹{activeRide.fareEstimate}
                  </div>
                  <div style={{ fontSize: '10px', color: '#166534', marginTop: '4px' }}>
                    {activeRide.tripDistance} km · ~{activeRide.tripDuration} min
                    {activeRide.surgeInfo && (
                      <span style={{ color: '#EA580C', marginLeft: '6px' }}>
                        · {activeRide.surgeInfo.label}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ACCEPTED: Driver assigned */}
          {!isSearching && activeRide.status === 'ACCEPTED' && activeRide.acceptedDriverId && (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                <div style={{ padding: '4px 10px', borderRadius: '12px', fontSize: '10px', fontWeight: 600, background: '#DCFCE7', color: '#16C15D' }}>
                  DRIVER ASSIGNED
                </div>
              </div>

              <div style={{ background: '#F0FDF4', borderRadius: '10px', padding: '12px', marginBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    width: '40px', height: '40px', borderRadius: '50%', background: '#16C15D',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFF', fontWeight: 700, fontSize: '16px',
                  }}>
                    {activeRide.acceptedDriverId.name?.[0] || 'D'}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>{activeRide.acceptedDriverId.name}</div>
                    <div style={{ fontSize: '11px', color: '#64748B' }}>
                      {activeRide.acceptedDriverId.vehicleModel} · {activeRide.acceptedDriverId.vehicleNumber}
                    </div>
                  </div>
                  <a href={`tel:${activeRide.acceptedDriverId.phone || ''}`} style={{
                    width: '36px', height: '36px', borderRadius: '50%',
                    background: activeRide.acceptedDriverId.phone ? '#16C15D' : '#CBD5E1',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFF', textDecoration: 'none',
                    cursor: activeRide.acceptedDriverId.phone ? 'pointer' : 'not-allowed',
                  }}>
                    <Phone size={16} />
                  </a>
                </div>
              </div>

              {/* Driver Location Map */}
              {activeRide.acceptedDriverId?.currentLocation && (
                <div style={{ marginBottom: '12px' }}>
                  <LiveRideMap
                    driver={activeRide.acceptedDriverId.currentLocation}
                    pickup={activeRide.pickupLocation}
                    drop={activeRide.dropLocation}
                    status={activeRide.status}
                    height="300px"
                  />
                  <div style={{ marginTop: '8px', fontSize: '11px', color: '#64748B', textAlign: 'center' }}>
                    Live driver tracking
                  </div>
                </div>
              )}

              {/* Fare preview */}
              {activeRide.fareEstimate && (
                <div style={{ background: '#FFFBEB', borderRadius: '10px', padding: '10px', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <IndianRupee size={16} color="#D97706" />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: '10px', fontWeight: 600, color: '#92400E' }}>ESTIMATED FARE</div>
                    <div style={{ fontSize: '18px', fontWeight: 800, color: '#92400E' }}>₹{activeRide.fareEstimate}</div>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: '10px', color: '#92400E' }}>
                    <div>{activeRide.tripDistance} km</div>
                    <div>~{activeRide.tripDuration} min</div>
                  </div>
                </div>
              )}


              <div style={{ marginBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 0' }}>
                  <MapPin size={14} color="#16C15D" />
                  <span style={{ fontSize: '12px', color: '#0F172A' }}>{activeRide.pickupLocation?.address}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 0' }}>
                  <MapPin size={14} color="#EF4444" />
                  <span style={{ fontSize: '12px', color: '#0F172A' }}>{activeRide.dropLocation?.address}</span>
                </div>
              </div>

              {activeRide.acceptedDriverId.currentLocation && (
                <div style={{ background: '#F8FAFC', borderRadius: '8px', padding: '10px', fontSize: '11px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '12px' }}>
                  <Navigation size={12} />
                  Driver location: {activeRide.acceptedDriverId.currentLocation.coordinates[1].toFixed(5)}, {activeRide.acceptedDriverId.currentLocation.coordinates[0].toFixed(5)}
                </div>
              )}
            </div>
          )}

          {['ACCEPTED', 'DRIVER_ARRIVING'].includes(activeRide.status) && <PickupOtp code={activeRide.otp?.code} />}

          {/* DRIVER_ARRIVING */}
          {!isSearching && activeRide.status === 'DRIVER_ARRIVING' && activeRide.acceptedDriverId && (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                <div style={{ padding: '4px 10px', borderRadius: '12px', fontSize: '10px', fontWeight: 600, background: '#DBEAFE', color: '#2563EB' }}>
                  {activeRide.arrivedAt ? 'DRIVER REACHED PICKUP' : 'DRIVER ARRIVING'}
                </div>
                {!activeRide.arrivedAt && activeRide.pickupEtaMinutes && (
                  <span style={{ fontSize: '12px', color: '#2563EB', fontWeight: 700 }}>~{activeRide.pickupEtaMinutes} min away</span>
                )}
              </div>

              <div style={{ background: '#EFF6FF', borderRadius: '10px', padding: '12px', marginBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    width: '40px', height: '40px', borderRadius: '50%', background: '#2563EB',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFF', fontWeight: 700, fontSize: '16px',
                  }}>
                    {activeRide.acceptedDriverId.name?.[0] || 'D'}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>{activeRide.acceptedDriverId.name}</div>
                    <div style={{ fontSize: '11px', color: '#64748B' }}>
                      {activeRide.acceptedDriverId.vehicleModel} · {activeRide.acceptedDriverId.vehicleNumber}
                    </div>
                  </div>
                  <a href={`tel:${activeRide.acceptedDriverId.phone || ''}`} style={{
                    width: '36px', height: '36px', borderRadius: '50%', background: '#2563EB',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFF', textDecoration: 'none',
                  }}>
                    <Phone size={16} />
                  </a>
                </div>
              </div>

              {/* Driver Location Map */}
              {activeRide.acceptedDriverId?.currentLocation && (
                <div style={{ marginBottom: '12px' }}>
                  <LiveRideMap
                    driver={activeRide.acceptedDriverId.currentLocation}
                    pickup={activeRide.pickupLocation}
                    drop={activeRide.dropLocation}
                    status="DRIVER_ARRIVING"
                    height="300px"
                  />
                  <div style={{ marginTop: '8px', fontSize: '11px', color: '#64748B', textAlign: 'center' }}>
                    Live driver tracking
                  </div>
                </div>
              )}

              <div style={{ background: '#F8FAFC', borderRadius: '10px', padding: '12px', marginBottom: '12px', textAlign: 'center' }}>
                <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '6px', fontWeight: 600 }}>ESTIMATED PICKUP TIME</div>
                <div style={{ fontSize: '28px', fontWeight: 800, color: '#2563EB' }}>
                  {activeRide.pickupEtaMinutes || '--'}<span style={{ fontSize: '14px', fontWeight: 600, marginLeft: '4px' }}>min</span>
                </div>
                <div style={{ fontSize: '10px', color: '#64748B', marginTop: '6px' }}>Live ETA updates from driver</div>
              </div>

              <div style={{ marginBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 0' }}>
                  <MapPin size={14} color="#16C15D" />
                  <span style={{ fontSize: '12px', color: '#0F172A' }}>{activeRide.pickupLocation?.address}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 0' }}>
                  <MapPin size={14} color="#EF4444" />
                  <span style={{ fontSize: '12px', color: '#0F172A' }}>{activeRide.dropLocation?.address}</span>
                </div>
              </div>
            </div>
          )}

          {/* IN_PROGRESS */}
          {!isSearching && activeRide.status === 'IN_PROGRESS' && (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                <div style={{ padding: '4px 10px', borderRadius: '12px', fontSize: '10px', fontWeight: 600, background: '#DBEAFE', color: '#2563EB', display: 'inline-block' }}>
                  RIDE IN PROGRESS
                </div>
              </div>

              {activeRide.acceptedDriverId && (
                <div style={{ background: '#F0FDF4', borderRadius: '10px', padding: '12px', marginBottom: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{
                      width: '40px', height: '40px', borderRadius: '50%', background: '#16C15D',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFF', fontWeight: 700, fontSize: '16px',
                    }}>
                      {activeRide.acceptedDriverId.name?.[0] || 'D'}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>{activeRide.acceptedDriverId.name}</div>
                      <div style={{ fontSize: '11px', color: '#64748B' }}>
                        {activeRide.acceptedDriverId.vehicleModel} · {activeRide.acceptedDriverId.vehicleNumber}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Driver Location Map */}
              {activeRide.acceptedDriverId?.currentLocation && (
                <div style={{ marginBottom: '12px' }}>
                  <LiveRideMap
                    driver={activeRide.acceptedDriverId.currentLocation}
                    pickup={activeRide.pickupLocation}
                    drop={activeRide.dropLocation}
                    status="IN_PROGRESS"
                    height="300px"
                  />
                  <div style={{ marginTop: '8px', fontSize: '11px', color: '#64748B', textAlign: 'center' }}>
                    Live driver tracking
                  </div>
                </div>
              )}

              {/* Live ETA to drop */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '12px' }}>
                <div style={{ background: '#EFF6FF', borderRadius: '10px', padding: '12px', textAlign: 'center' }}>
                  <div style={{ fontSize: '10px', color: '#64748B', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                    <Clock size={10} /> ETA TO DROP
                  </div>
                  <div style={{ fontSize: '22px', fontWeight: 800, color: '#2563EB', marginTop: '4px' }}>
                    {activeRide.dropoffEtaMinutes || '--'}
                    <span style={{ fontSize: '12px', fontWeight: 600, marginLeft: '3px' }}>min</span>
                  </div>
                  <div style={{ fontSize: '9px', color: '#94A3B8', marginTop: '4px' }}>Live from driver</div>
                </div>
                <div style={{ background: '#F0FDF4', borderRadius: '10px', padding: '12px', textAlign: 'center' }}>
                  <div style={{ fontSize: '10px', color: '#64748B', fontWeight: 600 }}>DISTANCE LEFT</div>
                  <div style={{ fontSize: '22px', fontWeight: 800, color: '#16C15D', marginTop: '4px' }}>
                    {activeRide.distanceToDestination?.toFixed(1) || '--'}
                    <span style={{ fontSize: '12px', fontWeight: 600, marginLeft: '3px' }}>km</span>
                  </div>
                </div>
              </div>

              <div style={{ marginBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 0' }}>
                  <MapPin size={14} color="#EF4444" />
                  <span style={{ fontSize: '12px', color: '#0F172A', fontWeight: 600 }}>{activeRide.dropLocation?.address}</span>
                </div>
              </div>
            </div>
          )}

          <Link className="cab-track-live" href={`/customer/track/${activeRide._id}`}><Navigation size={17} /><span><strong>Track your driver live</strong><small>Map, ETA, OTP and trip sharing</small></span><ArrowRight size={17} /></Link>

          {/* Cancel button (for non-IN_PROGRESS active rides) */}
          {!['IN_PROGRESS', 'COMPLETED'].includes(activeRide.status) && (            <>
              {!showCancelInput ? (
                <button onClick={() => setShowCancelInput(true)} style={{
                  width: '100%', padding: '10px', border: '1px solid #FCA5A5', borderRadius: '10px',
                  background: '#FFF', color: '#EF4444', fontSize: '12px', fontWeight: 600, cursor: 'pointer', marginTop: '8px',
                }}>
                  Cancel Ride
                </button>
              ) : (
                <div style={{ marginTop: '8px' }}>
                  <input type="text" placeholder="Reason (optional)" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} style={{
                    width: '100%', padding: '10px 12px', border: '1px solid #CBD5E1', borderRadius: '10px',
                    fontSize: '12px', outline: 'none', boxSizing: 'border-box', marginBottom: '8px',
                  }} />
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button onClick={() => { setShowCancelInput(false); setCancelReason(''); }} style={{
                      flex: 1, padding: '10px', border: '1px solid #CBD5E1', borderRadius: '10px',
                      background: '#FFF', color: '#0F172A', fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                    }}>
                      Keep Ride
                    </button>
                    <button onClick={handleCancelRide} style={{
                      flex: 1, padding: '10px', border: 'none', borderRadius: '10px', background: '#EF4444',
                      color: '#FFF', fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                    }}>
                      Confirm Cancel
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ============ Booking Form ============ */}
      {!hasActiveRide && scheduledResult && <div className="flow-card flow-success"><span className="flow-success-icon"><CheckCircle2 size={31} /></span><h2>Booking confirmed</h2><p className="flow-muted">{scheduledResult.count} scheduled ride{scheduledResult.count === 1 ? '' : 's'} added. We will match a driver closer to each pickup.</p><p className="flow-ticket-code">Booking ID: {scheduledResult.ids[0]}</p><div className="flow-actions"><Link className="flow-primary" href="/customer/my-trips">View my rides <ArrowRight size={16} /></Link><button className="flow-secondary" onClick={() => { setScheduledResult(null); setStage(0); }}>Book another</button></div></div>}
      {!hasActiveRide && !scheduledResult && (
        <div className={`cab-layout ${pickupIntent === 'SCHEDULED' ? (stage === 0 ? 'scheduled cab-schedule-flow' : 'scheduled') : ''}`}>
          <CustomerSurface asChild><section className="cab-sheet" aria-label="Cab booking">
            {pickupIntent === 'SCHEDULED' && !isEmergencyMode ? <div className="cab-reference-steps" aria-label={`Step ${stage + 1} of 3`}>{CAB_STAGES.map((label, index) => <div key={label} className={stage === index ? 'active' : index < stage ? 'done' : ''}><span>{index + 1}</span><strong>{label}</strong></div>)}</div> : <><div className="cab-step-heading"><span>STEP {stage + 1} OF 3</span><span>{CAB_STAGES[stage]}</span></div><div className="cab-progress" aria-label={`Step ${stage + 1} of 3`}><span style={{ width: `${((stage + 1) / 3) * 100}%` }} /></div></>}
            {isEmergencyMode && <div className="cab-urgent"><ShieldAlert size={20} /><span><strong>Urgent cab request</strong><small>We will request an immediate ride. Driver availability is confirmed after acceptance.{emergencyReason ? ` Reason: ${emergencyReason}` : ''}</small></span><button type="button" onClick={() => setIsEmergencyMode(false)} aria-label="Use standard cab booking">×</button></div>}

            {stage === 0 && pickupIntent === 'SCHEDULED' && !isEmergencyMode && <>
              <div className="booking-schedule-layout">
                <BookingCalendar
                  title="Select Travel Date(s)"
                  showLegend
                  maxDate={dateKey(new Date(clock + 89 * 86400000))}
                  dates={scheduleDates}
                  onDatesChange={handleScheduleDatesChange}
                  pattern={schedulePattern}
                />
                <div className="booking-schedule-side">
                  <CustomerSurface asChild><section className="booking-schedule-panel cab-time-card">
                    <h3><Clock size={31} /> Select Time</h3>
                    <div className="booking-schedule-times">
                      <label><span>Pickup Time <em>*</em></span><input type="time" value={scheduleTime} onChange={(event) => setScheduleTime(event.target.value)} required /></label>
                      <label><span>Return Time <em>*</em></span><input type="time" value={returnTime} onChange={(event) => setReturnTime(event.target.value)} disabled={!roundTrip} required={roundTrip} /></label>
                    </div>
                    <div className="cab-return-choice cab-return-choice-schedule" role="group" aria-label="Trip type"><button type="button" className={roundTrip ? 'selected' : ''} aria-pressed={roundTrip} onClick={() => setRoundTrip(true)}>Return ride</button><button type="button" className={!roundTrip ? 'selected' : ''} aria-pressed={!roundTrip} onClick={() => setRoundTrip(false)}>One way</button></div>
                  </section></CustomerSurface>
                  <CustomerSurface asChild><section className="booking-schedule-panel cab-same-time-card">
                    <label className="booking-same-time">
                      <CalendarDays size={38} />
                      <span><strong>Apply Same Time for Multiple Days</strong><small>{sameTimeForAll ? 'Use the selected pickup and return time for all chosen dates.' : 'Set a different pickup and return time for each date below.'}</small></span>
                      <input type="checkbox" aria-label="Apply same time for multiple days" checked={sameTimeForAll} onChange={(event) => setSameTimeForAll(event.target.checked)} />
                    </label>
                    {!sameTimeForAll && scheduleDates.length > 0 && <div className="booking-date-times">{scheduleDates.map((date) => <div className="booking-date-time-row" key={date}><strong>{new Date(`${date}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</strong><div className="booking-schedule-times"><label>Pickup<input type="time" value={timesFor(date).pickup} onChange={(event) => setDateTimes((previous) => ({ ...previous, [date]: { pickup: event.target.value, returning: timesFor(date).returning } }))} /></label>{roundTrip && <label>Return<input type="time" value={timesFor(date).returning} onChange={(event) => setDateTimes((previous) => ({ ...previous, [date]: { pickup: timesFor(date).pickup, returning: event.target.value } }))} /></label>}</div></div>)}</div>}
                  </section></CustomerSurface>
                  <CustomerSurface asChild><section className="booking-schedule-panel cab-pattern-card">
                    <h3><RefreshCw size={31} /> Booking Pattern</h3>
                    <div className="booking-pattern">
                      {([
                        ['single', 'One Time', 'Selected Date Only', CalendarCheck2],
                        ['multiple', 'Multiple Dates', 'Custom Selection', Copy],
                        ['range', 'All Days', 'Date Range', CalendarDays],
                      ] as const).map(([value, label, detail, Icon]) => <button type="button" key={value} className={schedulePattern === value ? 'selected' : ''} aria-pressed={schedulePattern === value} onClick={() => { if (value === schedulePattern) return; setSchedulePattern(value); setScheduleDates(value === 'single' ? scheduleDates.slice(0, 1) : value === 'multiple' ? scheduleDates : []); setSameTimeForAll(true); }}><span className="booking-pattern-check">{schedulePattern === value && <CheckCircle2 size={21} />}</span><Icon size={25} /><span><strong>{label}</strong> <small>({detail})</small></span></button>)}
                    </div>
                  </section></CustomerSurface>
                </div>
              </div>
              {scheduleIssue && <p className="flow-error cab-schedule-error" role="alert">{scheduleIssue}</p>}
              <CustomerAction className="cab-primary cab-check-availability" disabled={scheduleDates.length === 0} onClick={() => { if (scheduleIssue) { addToast(scheduleIssue, 'error'); return; } setStage(1); }}>Check Availability <ArrowRight size={36} /></CustomerAction>
              <p className="cab-schedule-disclaimer">Book up to 30 dates within 90 days. A driver is matched closer to pickup.</p>
              <button type="button" className="cab-ride-now-link" onClick={() => setPickupIntent('IMMEDIATE')}>Need a cab now? Ride now <ArrowRight size={17} /></button>
            </>}

            {stage === 0 && pickupIntent === 'IMMEDIATE' && <>
              <h2>Where to?</h2><p className="cab-subtitle">Set your pickup and destination to see your ride.</p>
              <div className="cab-route-inputs">
                <button type="button" className="cab-location-row" onClick={() => setLocationPicker('pickup')}><span className="cab-point pickup" /><span className="cab-location-copy"><small>Pickup</small><strong>{conciseAddress(pickup?.address) || 'Choose pickup location'}</strong></span><ArrowRight size={17} /></button>
                {stops.map((stop, index) => <div className="cab-stop-row" key={index}><button type="button" className="cab-location-row" onClick={() => setLocationPicker(index)}><span className="cab-point stop" /><span className="cab-location-copy"><small>Stop {index + 1}</small><strong>{conciseAddress(stop?.address) || 'Choose stop location'}</strong></span><ArrowRight size={17} /></button><button type="button" className="cab-remove-stop" aria-label={`Remove stop ${index + 1}`} onClick={() => removeStop(index)}><Trash2 size={17} /></button></div>)}
                <button type="button" className="cab-location-row" onClick={() => setLocationPicker('drop')}><span className="cab-point drop" /><span className="cab-location-copy"><small>Destination</small><strong>{conciseAddress(drop?.address) || 'Choose destination'}</strong></span><ArrowRight size={17} /></button>
              </div>
              {stops.length < 3 && <button type="button" className="cab-add-stop" onClick={addStop}><Plus size={16} /> Add a stop</button>}
              <div className="cab-divider" />
              <h3>When do you need a ride?</h3>
              <div className="cab-timing-grid"><button type="button" className="cab-timing selected" onClick={() => setPickupIntent('IMMEDIATE')}><Navigation size={19} /><span><strong>Ride now</strong><small>Request a nearby cab</small></span></button><button type="button" className="cab-timing" disabled={isEmergencyMode} onClick={() => setPickupIntent('SCHEDULED')}><Clock size={19} /><span><strong>Schedule</strong><small>Choose a future time</small></span></button></div>
              {!isEmergencyMode && <button type="button" className="cab-urgent-entry" onClick={() => { setIsEmergencyMode(true); setPickupIntent('IMMEDIATE'); }}><ShieldAlert size={17} /><span><strong>Need an urgent cab?</strong><small>Immediate request; arrival depends on driver availability.</small></span><ArrowRight size={16} /></button>}
              <button type="button" className="cab-primary" disabled={!pickup || !drop || stops.some((stop) => !stop)} onClick={() => setStage(1)}>See ride <ArrowRight size={18} /></button>
            </>}

            {stage === 1 && <>
              <button type="button" className="cab-back" onClick={() => setStage(0)}><ArrowLeft size={17} /> {pickupIntent === 'SCHEDULED' ? 'Edit date & time' : 'Edit route'}</button>
              <h2>{pickupIntent === 'SCHEDULED' ? 'Ride details' : 'Your ride'}</h2><p className="cab-subtitle">{pickupIntent === 'SCHEDULED' ? 'Choose your pickup and destination. A driver is matched closer to travel.' : 'A nearby cab will be matched after you request.'}</p>
              {pickupIntent === 'SCHEDULED' && <div className="cab-return-choice" role="group" aria-label="Trip type"><button type="button" className={roundTrip ? 'selected' : ''} aria-pressed={roundTrip} onClick={() => setRoundTrip(true)}>Return ride</button><button type="button" className={!roundTrip ? 'selected' : ''} aria-pressed={!roundTrip} onClick={() => setRoundTrip(false)}>One way</button></div>}
              {pickupIntent === 'SCHEDULED' && <><div className="cab-route-inputs"><button type="button" className="cab-location-row" onClick={() => setLocationPicker('pickup')}><span className="cab-point pickup" /><span className="cab-location-copy"><small>Pickup</small><strong>{conciseAddress(pickup?.address) || 'Choose pickup location'}</strong></span><ArrowRight size={17} /></button>{stops.map((stop, index) => <div className="cab-stop-row" key={index}><button type="button" className="cab-location-row" onClick={() => setLocationPicker(index)}><span className="cab-point stop" /><span className="cab-location-copy"><small>Stop {index + 1}</small><strong>{conciseAddress(stop?.address) || 'Choose stop location'}</strong></span><ArrowRight size={17} /></button><button type="button" className="cab-remove-stop" aria-label={`Remove stop ${index + 1}`} onClick={() => removeStop(index)}><Trash2 size={17} /></button></div>)}<button type="button" className="cab-location-row" onClick={() => setLocationPicker('drop')}><span className="cab-point drop" /><span className="cab-location-copy"><small>Destination</small><strong>{conciseAddress(drop?.address) || 'Choose destination'}</strong></span><ArrowRight size={17} /></button></div>{stops.length < 3 && <button type="button" className="cab-add-stop" onClick={addStop}><Plus size={16} /> Add a stop</button>}</>}

              <div className="cab-ride-options" role="radiogroup" aria-label="Choose a ride">
                {RIDE_CLASSES.map((option) => {
                  const selected = rideClass === option.key;
                  const fare = previewEstimate ? fareForClass(previewEstimate.estimated, option.key) : null;
                  return <button type="button" role="radio" aria-checked={selected} key={option.key} className={`cab-ride-option ${selected ? 'selected' : ''}`} onClick={() => setRideClass(option.key)}>
                    <div className="cab-car-icon"><Car size={25} strokeWidth={1.8} /></div>
                    <div className="cab-ride-name"><strong>{option.name}</strong><small>{option.tagline} · {option.capacity} seats</small></div>
                    <div className="cab-ride-fare">{fare ? `₹${fare}` : '—'}<small>{selected ? `~${option.etaMinutes} min away` : 'estimate'}</small></div>
                  </button>;
                })}
              </div>
              {previewEstimate && <div className="cab-trip-metrics"><span><Navigation size={15} /> {previewEstimate.distanceKm} km</span><span><Clock size={15} /> About {previewEstimate.durationMinutes} min</span></div>}
              <div className="cab-fare-disclaimer">Fare is an estimate. The final amount can change with the actual route, traffic and demand.</div>
              <details className="cab-preferences"><summary>Ride preferences <span>Optional</span></summary><div className="cab-preference-body"><label className="cab-text-label">Preferred driver language<input value={preferences.driverLanguage} onChange={(event) => setPreferences((previous) => ({ ...previous, driverLanguage: event.target.value }))} placeholder="Optional" maxLength={40} /></label><label className="cab-text-label">Note for driver<input value={preferences.note} onChange={(event) => setPreferences((previous) => ({ ...previous, note: event.target.value }))} placeholder="Gate number, landmark, etc." maxLength={300} /></label><p>Preferences are requests and depend on driver availability.</p></div></details>
              <button type="button" className="cab-primary" disabled={!pickup || !drop || stops.some((stop) => !stop)} onClick={() => setStage(2)}>Review ride <ArrowRight size={18} /></button>
            </>}

            {stage === 2 && <>
              <button type="button" className="cab-back" onClick={() => setStage(1)}><ArrowLeft size={17} /> Back to ride</button>
              <h2>Review your ride</h2><p className="cab-subtitle">Check the details before we look for a driver.</p>
              <div className="cab-review-route"><div><span className="cab-point pickup" /><span><small>Pickup</small><strong title={pickup?.address}>{conciseAddress(pickup?.address)}</strong></span></div>{validStops.map((stop, index) => <div key={index}><span className="cab-point stop" /><span><small>Stop {index + 1}</small><strong title={stop.address}>{conciseAddress(stop.address)}</strong></span></div>)}<div><span className="cab-point drop" /><span><small>Destination</small><strong title={drop?.address}>{conciseAddress(drop?.address)}</strong></span></div></div>
              <div className="cab-review-detail"><span>Pickup time</span><strong>{pickupIntent === 'SCHEDULED' && scheduledPickupAt ? new Date(scheduledPickupAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Now'}</strong></div>
              {pickupIntent === 'SCHEDULED' && <div className="cab-review-detail"><span>Booking pattern</span><strong>{scheduleDates.length} date{scheduleDates.length === 1 ? '' : 's'} · {roundTrip ? 'Outward and return' : 'One way'}</strong></div>}
              {pickupIntent === 'SCHEDULED' && <div className="cab-review-schedule"><strong>Scheduled pickups</strong>{scheduleDates.map((date) => <div key={date}><span>{new Date(`${date}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span><span>{timesFor(date).pickup}{roundTrip ? ` · return ${timesFor(date).returning}` : ''}</span></div>)}</div>}
              <div className="cab-review-detail"><span>Ride</span><strong>{RIDE_CLASSES.find((option) => option.key === rideClass)?.name} · {RIDE_CLASSES.find((option) => option.key === rideClass)?.capacity} seats</strong></div>
              <h3 className="cab-payment-heading">Payment</h3>
              <div className="cab-payment-list"><label><input type="radio" name="paymentIntent" checked={preferences.paymentIntent === 'ON_RIDE'} onChange={() => setPreferences((previous) => ({ ...previous, paymentIntent: 'ON_RIDE' }))} /><IndianRupee size={19} /><span><strong>Pay on ride</strong><small>Settle after the trip</small></span></label><label><input type="radio" name="paymentIntent" checked={preferences.paymentIntent === 'ONLINE_AFTER_RIDE'} onChange={() => setPreferences((previous) => ({ ...previous, paymentIntent: 'ONLINE_AFTER_RIDE' }))} /><CreditCard size={19} /><span><strong>Pay online later</strong><small>Pay when the final fare is known</small></span></label></div>
              {previewEstimate && <div className="cab-total"><span><small>Estimated fare {pickupIntent === 'SCHEDULED' ? 'per ride' : ''}</small><strong>₹{fareForClass(previewEstimate.estimated, rideClass)}</strong></span><span>{previewEstimate.distanceKm} km · ~{previewEstimate.durationMinutes} min</span></div>}
              <p className="cab-final-note">Final fare may change with route, traffic and demand. Payment is collected after the trip.</p>
              {pickupIntent === 'IMMEDIATE' && !isConnected && <p className="cab-connect-warning">Connecting to dispatch… Please wait before requesting.</p>}
              <button type="button" className={`cab-primary ${isEmergencyMode ? 'urgent' : ''}`} onClick={pickupIntent === 'SCHEDULED' ? handleScheduleRides : handleRequestRide} disabled={!pickup || !drop || (pickupIntent === 'SCHEDULED' ? !scheduleValid || scheduling : !isConnected || isSearching)}>{scheduling || isSearching ? <Loader size={18} className="spin" /> : isEmergencyMode ? <ShieldAlert size={18} /> : <Car size={18} />}{scheduling ? 'Scheduling rides…' : isSearching ? 'Finding your driver…' : isEmergencyMode ? 'Request urgent cab' : pickupIntent === 'SCHEDULED' ? `Confirm ${scheduleDates.length * (roundTrip ? 2 : 1)} scheduled ride${scheduleDates.length * (roundTrip ? 2 : 1) === 1 ? '' : 's'}` : 'Request cab'}</button>
            </>}
          </section></CustomerSurface>
          <aside className="cab-map-panel" aria-label="Location map"><div className="cab-map-head"><span><MapPin size={16} /> Location preview</span><small>{pickup && drop ? 'Pickup and destination' : 'Add locations to preview your journey'}</small></div><CabMapPreview pickup={pickup} drop={drop} stops={validStops} /><div className="cab-map-footer"><span className="cab-map-legend"><i className="pickup" /> Pickup</span><span className="cab-map-legend"><i className="drop" /> Destination</span>{validStops.length > 0 && <span className="cab-map-legend"><i className="stop" /> Stop</span>}</div></aside>
        </div>
      )}

      {activeRide?.status === 'SCHEDULED' && !scheduledResult && <div className="flow-status" style={{ marginBottom: 16 }}>Your cab for {activeRide.scheduledPickupAt ? new Date(activeRide.scheduledPickupAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'your chosen time'} is scheduled. <Link href="/customer/my-trips" className="flow-inline-link">View bookings</Link></div>}

      {/* Location Selector Modal */}
      {locationPicker !== null && (
        <LocationSelector
          type={typeof locationPicker === 'number' ? 'stop' : locationPicker}
          initialAddress={
            locationPicker === 'pickup' ? pickup?.address :
            locationPicker === 'drop' ? drop?.address :
            stops[locationPicker as number]?.address
          }
          initialCoordinates={
            locationPicker === 'pickup' ? pickup?.coordinates :
            locationPicker === 'drop' ? drop?.coordinates :
            stops[locationPicker as number]?.coordinates
          }
          onLocationSelect={handleLocationSelect}
          onCancel={() => setLocationPicker(null)}
        />
      )}
    </div>
  );
}
