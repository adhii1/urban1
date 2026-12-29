'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Power,
  Navigation,
  CheckCircle2,
  X,
  Clock,
  Navigation2,
  Loader,
  Car,
  Crosshair,
  User,
} from 'lucide-react';
import { useDriverSocket } from '@/lib/hooks/useDriverSocket';
import type { ShuttleRide, ActiveShuttle } from '@/lib/hooks/useDriverSocket';
import { useToastStore } from '@/stores/toastStore';
import DriverLocationPicker from './DriverLocationPicker';
import DriverMap from '@/components/shared/DriverMap';
import LiveRideMap from '@/components/shared/LiveRideMap';

export default function DriverRideQueuePage() {
  const {
    isConnected,
    isOnline,
    incomingRides,
    activeRide,
    goOnline,
    goOffline,
    updateLocation,
    acceptRide,
    rejectRide,
    headToPickup,
    markReached,
    verifyOtp,
    completeRide,
    cancelRide,
    shuttleMode,
    enterShuttleMode,
    exitShuttleMode,
    shuttleListing,
    activeShuttle,
    isLoadingShuttleListing,
    fetchShuttleListing,
    acceptShuttleRides,
    verifyShuttlePickup,
    completeShuttleDrop,
    cancelShuttle,
  } = useDriverSocket();
  const addToast = useToastStore((s) => s.addToast);

  const [otp, setOtp] = useState('');
  const [isLocating, setIsLocating] = useState(false);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [manualLocation, setManualLocation] = useState<{ lat: number; lng: number; address: string } | null>(null);
  const [deviceLocation, setDeviceLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [selectedShuttleRideIds, setSelectedShuttleRideIds] = useState<Set<string>>(new Set());
  const [shuttleOtps, setShuttleOtps] = useState<Record<string, string>>({});
  const locationIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const shuttleModeRef = useRef(shuttleMode);
  shuttleModeRef.current = shuttleMode;

  // Periodically update driver location when online
  useEffect(() => {
    if (isOnline) {
      const loc = manualLocation;
      if (loc) {
        updateLocation(loc.lat, loc.lng);
        if (shuttleModeRef.current) fetchShuttleListing(loc.lat, loc.lng);
        locationIntervalRef.current = setInterval(() => {
          updateLocation(loc.lat, loc.lng);
          if (shuttleModeRef.current) fetchShuttleListing(loc.lat, loc.lng);
        }, activeRide ? 6000 : 30000);
      } else if (navigator.geolocation) {
        const onError = (err: GeolocationPositionError) => {
          addToast(`Location update failed: ${err.message || 'unknown error'}`, 'error');
        };
        const onSuccess = (pos: GeolocationPosition) => {
          setDeviceLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          updateLocation(pos.coords.latitude, pos.coords.longitude);
          if (shuttleModeRef.current) fetchShuttleListing(pos.coords.latitude, pos.coords.longitude);
        };

        locationIntervalRef.current = setInterval(() => {
          navigator.geolocation.getCurrentPosition(onSuccess, onError, {
            enableHighAccuracy: true,
            timeout: 10000,
          });
        }, activeRide ? 6000 : 30000); // faster updates during a live trip

        // Initial location
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            setDeviceLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
            updateLocation(pos.coords.latitude, pos.coords.longitude);
            if (shuttleModeRef.current) fetchShuttleListing(pos.coords.latitude, pos.coords.longitude);
          },
          onError,
          { enableHighAccuracy: true, timeout: 10000 }
        );
      }
    }
    return () => {
      if (locationIntervalRef.current) clearInterval(locationIntervalRef.current);
    };
  }, [isOnline, updateLocation, addToast, manualLocation, fetchShuttleListing, activeRide?.rideRequestId]);

  const handleToggleOnline = () => {
    if (isOnline) {
      goOffline();
      setManualLocation(null);
      addToast('You are now offline', 'info');
      return;
    }
    // Show map picker so driver can select a location (e.g. Bangalore)
    setShowLocationPicker(true);
  };

  const handleChangeLocation = () => {
    setShowLocationPicker(true);
  };

  const handleLocationConfirmed = (lat: number, lng: number, address: string) => {
    setShowLocationPicker(false);
    const loc = { lat, lng, address };
    setManualLocation(loc);
    if (isOnline) {
      updateLocation(lat, lng);
      if (shuttleMode) fetchShuttleListing(lat, lng);
      addToast(`Location updated: ${address}`, 'success');
    } else {
      goOnline(lat, lng);
      if (shuttleMode) fetchShuttleListing(lat, lng);
      addToast(`Online at: ${address}`, 'success');
    }
  };

  const handleAccept = (rideRequestId: string) => {
    acceptRide(rideRequestId);
  };

  const handleHeadToPickup = () => {
    if (!activeRide) return;
    headToPickup(activeRide.rideRequestId);
  };

  const handleReject = (rideRequestId: string) => {
    rejectRide(rideRequestId);
  };

  const handleVerifyOtp = () => {
    if (!activeRide) return;
    if (otp.length !== 6) {
      addToast('Please enter a 6-digit OTP', 'warning');
      return;
    }
    verifyOtp(activeRide.rideRequestId, otp);
    setOtp('');
  };

  const handleComplete = () => {
    if (!activeRide) return;
    completeRide(activeRide.rideRequestId);
  };

  const handleCancel = () => {
    if (!activeRide) return;
    if (confirm('Are you sure you want to cancel this ride?')) {
      cancelRide(activeRide.rideRequestId, 'Driver cancelled');
    }
  };

  const buildNavUrl = (dest: { address: string; coordinates: [number, number] }, waypoints?: any[]) => {
    const [lng, lat] = dest.coordinates;
    let url = `https://www.google.com/maps/dir/?api=1&origin=Current+Location&destination=${lat},${lng}&travelmode=driving`;
    if (waypoints && waypoints.length > 0) {
      const wpStr = waypoints.map((w) => `${w.coordinates[1]},${w.coordinates[0]}`).join('|');
      url += `&waypoints=${wpStr}`;
    }
    return url;
  };

  console.log('[FRONTEND_RENDER]', 'rendering page', {
    'incomingRides.length': incomingRides.length,
    activeRide: activeRide ? { rideRequestId: activeRide.rideRequestId, status: activeRide.status } : null,
    activeShuttle: activeShuttle ? { shuttleSessionId: activeShuttle.shuttleSessionId, status: activeShuttle.status } : null,
    shuttleMode
  });

  if (incomingRides.length > 0) {
    if (shuttleMode) {
      console.log('[FRONTEND_FILTER]', 'Hidden because:\nshuttleMode=true');
    } else if (activeShuttle) {
      console.log('[FRONTEND_FILTER]', 'Hidden because:\nactiveShuttle=true');
    }
  } else {
    console.log('[FRONTEND_FILTER]', 'Hidden because:\nincomingRides.length=0');
  }

  return (
    <div>
      <div style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFF' }}>Ride Queue</h2>
        <p style={{ fontSize: '12px', color: '#94A3B8', marginTop: '4px' }}>
          Real-time ride requests and active trip management
        </p>
      </div>

      {/* Driver Location Picker Modal */}
      {showLocationPicker && (
        <DriverLocationPicker
          onConfirm={handleLocationConfirmed}
          onCancel={() => setShowLocationPicker(false)}
        />
      )}

      {/* Connection + Online Status */}
      <div style={{
        background: 'rgba(255,255,255,0.03)', borderRadius: '14px', padding: '16px',
        border: '1px solid rgba(255,255,255,0.08)', marginBottom: '16px',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <span style={{
                width: '8px', height: '8px', borderRadius: '50%',
                background: isConnected ? '#16C15D' : '#EF4444',
                boxShadow: isConnected ? '0 0 8px #16C15D' : '0 0 8px #EF4444',
              }} />
              <span style={{ fontSize: '12px', color: '#FFF', fontWeight: 600 }}>
                {isConnected ? 'Connected' : 'Disconnected'}
              </span>
            </div>
            <p style={{ fontSize: '11px', color: '#94A3B8' }}>
              {isOnline ? 'Receiving ride requests' : 'Go online to receive rides'}
            </p>
          </div>
          <button
            onClick={handleToggleOnline}
            disabled={isLocating}
            style={{
              padding: '10px 20px', borderRadius: '24px', border: 'none',
              background: isOnline ? '#EF4444' : '#16C15D',
              color: '#FFF', fontSize: '12px', fontWeight: 700,
              cursor: isLocating ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', gap: '6px',
              opacity: isLocating ? 0.6 : 1,
            }}
          >
            {isLocating ? <Loader size={14} /> : <Power size={14} />}
            {isLocating ? 'Locating...' : isOnline ? 'Go Offline' : 'Go Online'}
          </button>
        </div>

        {/* Change Location button — visible when online with manual location */}
        {isOnline && manualLocation && (
          <div style={{
            marginTop: '12px', paddingTop: '12px',
            borderTop: '1px solid rgba(255,255,255,0.06)',
          }}>
            <button
              onClick={handleChangeLocation}
              style={{
                width: '100%', padding: '8px 12px', borderRadius: '8px',
                border: '1px solid rgba(22,193,93,0.25)', background: 'rgba(22,193,93,0.08)',
                color: '#16C15D', fontSize: '11px', fontWeight: 600, cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
              }}
            >
              <Crosshair size={12} />
              <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                📍 {manualLocation.address}
              </span>
              <span style={{ fontSize: '10px', opacity: 0.7, whiteSpace: 'nowrap' }}>Change</span>
            </button>
          </div>
        )}

        {isOnline && (
          <div style={{
            marginTop: '12px', paddingTop: '12px',
            borderTop: '1px solid rgba(255,255,255,0.06)',
          }}>
            <p style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '8px' }}>DRIVER MODE</p>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={() => { exitShuttleMode(); setSelectedShuttleRideIds(new Set()); }}
                style={{
                  flex: 1, padding: '10px', borderRadius: '8px',
                  border: '1px solid',
                  borderColor: !shuttleMode ? 'rgba(22,193,93,0.5)' : 'rgba(255,255,255,0.1)',
                  background: !shuttleMode ? 'rgba(22,193,93,0.15)' : 'rgba(255,255,255,0.03)',
                  color: !shuttleMode ? '#16C15D' : '#94A3B8',
                  fontSize: '12px', fontWeight: 700, cursor: 'pointer',
                }}
              >
                Solo Ride
              </button>
              <button
                onClick={() => { enterShuttleMode(); fetchShuttleListing(manualLocation?.lat || 0, manualLocation?.lng || 0); setSelectedShuttleRideIds(new Set()); }}
                style={{
                  flex: 1, padding: '10px', borderRadius: '8px',
                  border: '1px solid',
                  borderColor: shuttleMode ? 'rgba(37,99,235,0.5)' : 'rgba(255,255,255,0.1)',
                  background: shuttleMode ? 'rgba(37,99,235,0.15)' : 'rgba(255,255,255,0.03)',
                  color: shuttleMode ? '#2563EB' : '#94A3B8',
                  fontSize: '12px', fontWeight: 700, cursor: 'pointer',
                }}
              >
                Shuttle Mode
              </button>
            </div>
          </div>
        )}
      </div>

      {activeRide && <section className="trip-guide trip-panel trip-current">
        <div className="trip-panel-top"><span className="trip-eyebrow">CURRENT CAB RIDE</span><span className="trip-status">{activeRide.status === 'IN_PROGRESS' ? 'Customer on board' : activeRide.arrivedAt ? 'Reached pickup' : 'Heading to pickup'}</span></div>
        <h2>{activeRide.customerName || 'Your customer'}</h2>
        <p className="trip-address">{activeRide.status === 'IN_PROGRESS' ? activeRide.drop?.address : activeRide.pickup?.address}</p>
        <div className="trip-steps"><span className={!activeRide.arrivedAt ? 'current' : ''}>1. Reach pickup</span><span className={activeRide.arrivedAt && activeRide.status !== 'IN_PROGRESS' ? 'current' : ''}>2. Verify OTP</span><span className={activeRide.status === 'IN_PROGRESS' ? 'current' : ''}>3. Drop off</span></div>
        <div className="driver-live-map">
          <LiveRideMap
            driver={(() => { const position = manualLocation || deviceLocation; return position ? { coordinates: [position.lng, position.lat] as [number, number] } : null; })()}
            pickup={activeRide.pickup || null}
            drop={activeRide.drop || null}
            stops={(activeRide.stops || []).filter((stop) => stop?.coordinates)}
            status={activeRide.status}
            height="260px"
          />
        </div>
        <p className="trip-help">{activeRide.status === 'IN_PROGRESS' ? 'Follow the route to the customer’s destination.' : 'Mark Reached at the pickup. Ask the customer for their OTP before starting the ride.'}</p>
        {activeRide.status === 'IN_PROGRESS' && activeRide.drop ? <>
          <a className="trip-button secondary" href={buildNavUrl(activeRide.drop, activeRide.stops)} target="_blank" rel="noopener noreferrer"><Navigation size={18} />Navigate to Drop</a>
          <button className="trip-button" disabled={!isConnected} onClick={handleComplete}>Complete Ride</button>
        </> : <>
          {activeRide.pickup && <a className="trip-button secondary" href={buildNavUrl(activeRide.pickup)} target="_blank" rel="noopener noreferrer"><Navigation size={18} />Navigate to this pickup</a>}
          {activeRide.status === 'ACCEPTED' && <button className="trip-button" disabled={!isConnected} onClick={handleHeadToPickup}>Head to pickup</button>}
          {activeRide.status === 'DRIVER_ARRIVING' && (activeRide.arrivedAt ? <form className="trip-next-action" onSubmit={(event) => { event.preventDefault(); handleVerifyOtp(); }}>
            <label htmlFor="cab-pickup-otp">Customer pickup OTP</label><p>Enter the code shared by this customer.</p><div className="trip-otp-row"><input id="cab-pickup-otp" inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" maxLength={6} minLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))} placeholder="6-digit OTP" required /><button className="trip-button" disabled={!isConnected || otp.length !== 6}>Verify</button></div>
          </form> : <button className="trip-button" disabled={!isConnected} onClick={() => markReached(activeRide.rideRequestId)}>Reached customer</button>)}
        </>}
        {activeRide.fareEstimate != null && <p className="trip-help">{activeRide.rideClassName || 'Uber Go'} · Estimated fare: ₹{activeRide.fareEstimate}. Final fare is confirmed after the ride.</p>}
        {!isConnected && <p role="status">Reconnecting… wait before updating the ride.</p>}
        {activeRide.status !== 'IN_PROGRESS' && <button className="trip-text-button" onClick={handleCancel}>Cancel ride</button>}
      </section>}

      {/* ActiveShuttle Panel */}
      {activeShuttle && (
        <ActiveShuttlePanel
          shuttle={activeShuttle}
          shuttleOtps={shuttleOtps}
          setShuttleOtps={setShuttleOtps}
          driverLocation={manualLocation ? { coordinates: [manualLocation.lng, manualLocation.lat] as [number, number] } : undefined}
          onReached={markReached}
          connected={isConnected}
          onVerifyPickup={(rideRequestId, otp) => verifyShuttlePickup(activeShuttle.shuttleSessionId, rideRequestId, otp)}
          onCompleteDrop={(rideRequestId) => completeShuttleDrop(activeShuttle.shuttleSessionId, rideRequestId)}
          onCancel={() => {
            if (confirm('Cancel entire shuttle? All customers will need to re-book.')) {
              cancelShuttle(activeShuttle.shuttleSessionId, 'Driver cancelled shuttle');
            }
          }}
        />
      )}

      {/* Shuttle Mode Listing */}
      {shuttleMode && !activeShuttle && (
        <>
          <div style={{
            background: 'rgba(37,99,235,0.08)', borderRadius: '14px', padding: '14px',
            border: '1px solid rgba(37,99,235,0.25)', marginBottom: '12px',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          }}>
            <div>
              <p style={{ fontSize: '13px', color: '#2563EB', fontWeight: 700 }}>Shuttle Mode</p>
              <p style={{ fontSize: '11px', color: '#94A3B8', marginTop: '2px' }}>
                Select rides to pick up multiple passengers
              </p>
            </div>
            <button
              onClick={() => {
                if (manualLocation) fetchShuttleListing(manualLocation.lat, manualLocation.lng);
              }}
              style={{
                padding: '8px 14px', background: 'rgba(37,99,235,0.2)',
                border: '1px solid rgba(37,99,235,0.4)', borderRadius: '8px',
                color: '#2563EB', fontSize: '11px', fontWeight: 700, cursor: 'pointer',
              }}
            >
              ↻ Refresh
            </button>
          </div>

          {isLoadingShuttleListing && (
            <div style={{
              background: 'rgba(255,255,255,0.03)', borderRadius: '14px', padding: '40px',
              textAlign: 'center', border: '1px solid rgba(255,255,255,0.08)', marginBottom: '12px',
            }}>
              <Loader size={24} color="rgba(255,255,255,0.3)" style={{ marginBottom: '8px' }} />
              <p style={{ fontSize: '13px', color: '#94A3B8' }}>Loading nearby rides...</p>
            </div>
          )}

          {!isLoadingShuttleListing && shuttleListing.length === 0 && (
            <div style={{
              background: 'rgba(255,255,255,0.03)', borderRadius: '14px', padding: '40px',
              textAlign: 'center', border: '1px solid rgba(255,255,255,0.08)',
            }}>
              <Navigation2 size={32} color="rgba(255,255,255,0.2)" style={{ marginBottom: '12px' }} />
              <p style={{ fontSize: '13px', color: '#94A3B8' }}>
                No rides nearby. Check back soon!
              </p>
            </div>
          )}

          {shuttleListing.length > 0 && (
            <>
              <ShuttleRideListing
                rides={shuttleListing}
                selectedIds={selectedShuttleRideIds}
                onToggle={(id) => {
                  setSelectedShuttleRideIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  });
                }}
                onAcceptSelected={() => {
                  if (selectedShuttleRideIds.size === 0) {
                    addToast('Select at least one ride', 'warning');
                    return;
                  }
                  acceptShuttleRides(Array.from(selectedShuttleRideIds));
                }}
              />
            </>
          )}
        </>
      )}

      {/* Solo Mode Incoming Rides */}
      {!shuttleMode && !activeShuttle && !activeRide && incomingRides.length === 0 && (
        <div style={{
          background: 'rgba(255,255,255,0.03)', borderRadius: '14px', padding: '40px',
          textAlign: 'center', border: '1px solid rgba(255,255,255,0.08)',
        }}>
          <Navigation2 size={32} color="rgba(255,255,255,0.2)" style={{ marginBottom: '12px' }} />
          <p style={{ fontSize: '13px', color: '#94A3B8' }}>
            Go online to start receiving ride requests
          </p>
        </div>
      )}

      {!shuttleMode && !activeShuttle && incomingRides.length > 0 && (
        <>
          <h3 style={{ fontSize: '14px', fontWeight: 700, color: '#FFF', marginBottom: '12px' }}>
            Incoming Requests ({incomingRides.length})
          </h3>
          {incomingRides.map((ride) => (
            <IncomingRideCard
              key={ride.rideRequestId}
              ride={ride}
              onAccept={() => handleAccept(ride.rideRequestId)}
              onReject={() => handleReject(ride.rideRequestId)}
            />
          ))}
        </>
      )}
    </div>
  );
}

function IncomingRideCard({
  ride,
  onAccept,
  onReject,
}: {
  ride: any;
  onAccept: () => void;
  onReject: () => void;
}) {
  console.log('[FRONTEND_RENDER]', 'IncomingRideCard rendered\n', {
    rideRequestId: ride.rideRequestId,
    isBundleOffer: !!ride.isBundleOffer,
    stopsLength: ride.stops?.length
  });

  const expiresAt = ride.expiresAt ? new Date(ride.expiresAt).getTime() : Date.now() + 60000;
  const [secondsLeft, setSecondsLeft] = useState(() => {
    const ms = expiresAt - Date.now();
    return Math.max(0, Math.floor(ms / 1000));
  });

  useEffect(() => {
    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        const ms = expiresAt - Date.now();
        return Math.max(0, Math.floor(ms / 1000));
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [expiresAt]);

  const minutes = Math.floor(secondsLeft / 60);
  const seconds = secondsLeft % 60;
  const isExpiring = secondsLeft < 30;

  return (
    <div style={{
      background: 'rgba(245,158,11,0.08)', borderRadius: '14px', padding: '14px',
      border: `1px solid ${isExpiring ? 'rgba(239,68,68,0.3)' : 'rgba(245,158,11,0.3)'}`,
      marginBottom: '10px',
      animation: isExpiring ? 'pulse 1s infinite' : 'none',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <span style={{
          fontSize: '11px', color: isExpiring ? '#EF4444' : '#F59E0B', fontWeight: 700,
          display: 'flex', alignItems: 'center', gap: '4px',
        }}>
          <Clock size={12} />
          {minutes}:{String(seconds).padStart(2, '0')} left
        </span>
        <span style={{ fontSize: '10px', color: '#94A3B8' }}>
          {ride.distanceKm !== undefined && ride.distanceKm !== null ? `${ride.distanceKm.toFixed(1)} km away` : 'distance unknown'} · ~{ride.etaMinutes ?? '?'} min
        </span>
      </div>

      {/* Which customer this offer is for — each incoming card carries its own
          rider's name from the server, so different requests are never
          indistinguishable here. Bundle offers list every rider. */}
      <p style={{ fontSize: '13px', color: '#FFF', fontWeight: 700, marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
        <User size={13} color="#F59E0B" />
        {ride.passengers && ride.passengers.length > 1
          ? ride.passengers.map((p: any) => p.customerName || 'Customer').join(', ')
          : (ride.customerName || ride.passengers?.[0]?.customerName || 'Customer')}
      </p>

      <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: '4px' }}>
          <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#16C15D' }} />
          <div style={{ width: '1px', flex: 1, background: 'rgba(255,255,255,0.2)', minHeight: '20px' }} />
          <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#EF4444' }} />
        </div>
        <div style={{ flex: 1 }}>
          <p style={{ fontSize: '12px', color: '#FFF', fontWeight: 600, marginBottom: '2px' }}>{ride.pickup?.address || 'Unknown pickup'}</p>
          <p style={{ fontSize: '12px', color: '#FFF', fontWeight: 600, marginTop: '16px' }}>{ride.drop?.address || 'Unknown drop'}</p>
        </div>
      </div>

      {ride.fareEstimate && (
        <div style={{ 
          background: 'rgba(22,193,93,0.15)', 
          border: '1px solid rgba(22,193,93,0.3)',
          borderRadius: '8px', 
          padding: '8px', 
          marginBottom: '10px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <div>
            <p style={{ fontSize: '10px', color: '#94A3B8', marginBottom: '2px' }}>{ride.rideClassName || 'Uber Go'} · ESTIMATED FARE</p>
            <p style={{ fontSize: '16px', color: '#16C15D', fontWeight: 700 }}>₹{ride.fareEstimate}</p>
          </div>
          {ride.tripDistance !== undefined && ride.tripDistance !== null && (
            <div style={{ textAlign: 'right' }}>
              <p style={{ fontSize: '10px', color: '#94A3B8', marginBottom: '2px' }}>TRIP DISTANCE</p>
              <p style={{ fontSize: '14px', color: '#FFF', fontWeight: 600 }}>{ride.tripDistance.toFixed(1)} km</p>
            </div>
          )}
        </div>
      )}

      {ride.stops && ride.stops.length > 0 && (
        <p style={{ fontSize: '10px', color: '#94A3B8', marginBottom: '10px' }}>
          + {ride.stops.length} additional stop{ride.stops.length > 1 ? 's' : ''}
        </p>
      )}

      <div style={{ display: 'flex', gap: '8px' }}>
        <button onClick={onReject} style={{
          flex: 1, padding: '10px', background: 'rgba(255,255,255,0.05)',
          border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px',
          color: '#94A3B8', fontSize: '12px', fontWeight: 600, cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px',
        }}>
          <X size={12} /> Reject
        </button>
        <button onClick={onAccept} style={{
          flex: 2, padding: '10px', background: '#16C15D', border: 'none',
          borderRadius: '8px', color: '#FFF', fontSize: '12px', fontWeight: 700,
          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px',
        }}>
          <CheckCircle2 size={12} /> Accept
        </button>
      </div>
    </div>
  );
}

function ShuttleRideListing({
  rides,
  selectedIds,
  onToggle,
  onAcceptSelected,
}: {
  rides: ShuttleRide[];
  selectedIds: Set<string>;
  onToggle: (id: string) => void;
  onAcceptSelected: () => void;
}) {
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
        <h3 style={{ fontSize: '14px', fontWeight: 700, color: '#FFF' }}>
          Nearby Rides ({rides.length})
        </h3>
        <span style={{ fontSize: '11px', color: '#94A3B8' }}>
          {selectedIds.size} selected
        </span>
      </div>
      {rides.map((ride) => {
        const isSelected = selectedIds.has(ride.rideRequestId);
        return (
          <div
            key={ride.rideRequestId}
            onClick={() => onToggle(ride.rideRequestId)}
            style={{
              background: isSelected ? 'rgba(37,99,235,0.12)' : 'rgba(255,255,255,0.03)',
              borderRadius: '14px', padding: '14px',
              border: `1px solid ${isSelected ? 'rgba(37,99,235,0.4)' : 'rgba(255,255,255,0.08)'}`,
              marginBottom: '10px', cursor: 'pointer',
              display: 'flex', alignItems: 'flex-start', gap: '12px',
            }}
          >
            <div style={{
              width: '20px', height: '20px', borderRadius: '50%', flexShrink: 0, marginTop: '2px',
              border: `2px solid ${isSelected ? '#2563EB' : '#475569'}`,
              background: isSelected ? '#2563EB' : 'transparent',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              {isSelected && (
                <CheckCircle2 size={12} color="#FFF" />
              )}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                <span style={{ fontSize: '12px', color: '#94A3B8' }}>
                  {ride.distanceKm !== undefined ? `${ride.distanceKm.toFixed(1)} km away` : ''}
                </span>
                <span style={{ fontSize: '12px', color: '#FFF', fontWeight: 600 }}>{ride.customerName}</span>
              </div>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '6px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: '4px' }}>
                  <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#16C15D' }} />
                  <div style={{ width: '1px', flex: 1, background: 'rgba(255,255,255,0.2)', minHeight: '20px' }} />
                  <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#EF4444' }} />
                </div>
                <div>
                  <p style={{ fontSize: '12px', color: '#FFF', fontWeight: 600, marginBottom: '16px' }}>
                    {ride.pickup?.address || 'Unknown pickup'}
                  </p>
                  <p style={{ fontSize: '12px', color: '#FFF', fontWeight: 600 }}>
                    {ride.drop?.address || 'Unknown drop'}
                  </p>
                </div>
              </div>
              {ride.fareEstimate && (
                <span style={{ fontSize: '14px', color: '#16C15D', fontWeight: 700 }}>
                  ₹{ride.fareEstimate}
                </span>
              )}
            </div>
          </div>
        );
      })}
      {rides.length > 0 && (
        <button
          onClick={onAcceptSelected}
          style={{
            width: '100%', padding: '14px', background: '#2563EB', border: 'none',
            borderRadius: '12px', color: '#FFF', fontSize: '13px', fontWeight: 700,
            cursor: 'pointer', marginTop: '4px',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
          }}
        >
          <CheckCircle2 size={16} />
          Accept {selectedIds.size > 0 ? `${selectedIds.size} ` : ''}Rides
        </button>
      )}
    </div>
  );
}

function ActiveShuttlePanel({ shuttle, shuttleOtps, setShuttleOtps, driverLocation, onVerifyPickup, onCompleteDrop, onReached, connected, onCancel }: {
  shuttle: ActiveShuttle;
  shuttleOtps: Record<string, string>;
  setShuttleOtps: (otps: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>)) => void;
  driverLocation?: { coordinates: [number, number] };
  onVerifyPickup: (rideRequestId: string, otp: string) => void;
  onCompleteDrop: (rideRequestId: string) => void;
  onReached: (rideRequestId: string) => void;
  connected: boolean;
  onCancel: () => void;
}) {
  const pending = shuttle.sequence.filter((stop) => stop.status === 'PENDING');
  const pickups = pending.filter((stop) => stop.type === 'PICKUP');
  const next = [...(pickups.length ? pickups : pending)].sort((a, b) => a.sequenceOrder - b.sequenceOrder)[0];
  const finished = shuttle.sequence.filter((stop) => stop.type === 'DROP' && stop.status === 'COMPLETED').length;
  const otp = next ? shuttleOtps[next.rideRequestId] || '' : '';
  const coords = next?.location.coordinates;
  return <section className="trip-guide trip-panel trip-current">
    <div className="trip-panel-top"><span className="trip-eyebrow">SHARED OFFICE RIDE</span><span className="trip-status">{finished}/{shuttle.totalRides} dropped off</span></div>
    {next ? <>
      <p className="trip-eyebrow trip-help">NEXT {next.type === 'PICKUP' ? 'CUSTOMER PICKUP' : 'DROP-OFF'}</p>
      <h2>{next.customerName}</h2><p className="trip-address">{next.location.address}</p>
      <div className="trip-steps"><span className={next.type === 'PICKUP' && !next.arrivedAt ? 'current' : ''}>1. Reach pickup</span><span className={next.arrivedAt && next.type === 'PICKUP' ? 'current' : ''}>2. Verify OTP</span><span className={next.type === 'DROP' ? 'current' : ''}>3. Continue route</span></div>
      <DriverMap driverLocation={driverLocation} allStops={[{ coordinates: next.location.coordinates, type: next.type, label: next.customerName, status: next.status, sequenceOrder: next.sequenceOrder }]} height="240px" showRouteLine={false} />
      {coords && <a className="trip-button secondary" href={`https://www.google.com/maps/dir/?api=1&destination=${coords[1]},${coords[0]}&travelmode=driving`} target="_blank" rel="noopener noreferrer"><Navigation size={18} />Navigate to this {next.type === 'PICKUP' ? 'pickup' : 'drop-off'}</a>}
      {next.type === 'PICKUP' ? next.arrivedAt ? <form className="trip-next-action" onSubmit={(event) => { event.preventDefault(); onVerifyPickup(next.rideRequestId, otp); }}>
        <label htmlFor="shared-pickup-otp">Customer pickup OTP</label><p>Ask {next.customerName} for their own code before boarding.</p>
        <div className="trip-otp-row"><input id="shared-pickup-otp" inputMode="numeric" autoComplete="off" pattern="[0-9]{4,6}" minLength={4} maxLength={6} value={otp} onChange={(event) => setShuttleOtps((prev) => ({ ...prev, [next.rideRequestId]: event.target.value.replace(/\D/g, '') }))} placeholder="Enter OTP" required /><button className="trip-button" disabled={!connected || otp.length < 4}>Verify & pick up</button></div>
      </form> : <button className="trip-button" disabled={!connected} onClick={() => onReached(next.rideRequestId)}>Reached customer</button> : <button className="trip-button" disabled={!connected} onClick={() => onCompleteDrop(next.rideRequestId)}>Confirm customer dropped off</button>}
      {!connected && <p role="status">Reconnecting… wait before updating this stop.</p>}
      <p className="trip-help">{pickups.length ? `${pickups.length} pickup${pickups.length === 1 ? '' : 's'} remaining. Each customer needs their own arrival and OTP confirmation before drop-offs begin.` : 'All pickups complete. Follow the drop-off sequence.'}</p>
    </> : <h2>All customers dropped off</h2>}
    <details className="trip-help"><summary>View all stops</summary><ol className="trip-passenger-list">{[...shuttle.sequence].sort((a, b) => a.sequenceOrder - b.sequenceOrder).map((stop) => <li key={`${stop.rideRequestId}-${stop.type}`}><span className="trip-passenger-number">{stop.sequenceOrder}</span><div><strong>{stop.customerName}</strong><p>{stop.location.address}</p><span>{stop.type === 'PICKUP' ? 'Pickup' : 'Drop-off'} · {stop.status === 'COMPLETED' ? 'Complete' : 'Pending'}</span></div></li>)}</ol></details>
    <button className="trip-text-button" onClick={onCancel}>Cancel shared ride</button>
  </section>;
}
