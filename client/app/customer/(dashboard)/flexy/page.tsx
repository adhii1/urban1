'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Clock3, MapPin, Ticket, Check } from 'lucide-react';
import { api } from '@/lib/api/client';
import LocationSelector from '../profile/LocationSelector';
import BookingCalendar from '@/components/customer/BookingCalendar';

type Location = { address: string; coordinates: [number, number] };
type Pass = { _id: string; subscriptionType: string; status: string; tripsRemaining?: number; tripAllowance?: number; startDate: string; endDate: string };

export default function FlexyRidePage() {
  const [passes, setPasses] = useState<Pass[]>([]);
  const [selectedPass, setSelectedPass] = useState('');
  const [pickup, setPickup] = useState<Location | null>(null);
  const [drop, setDrop] = useState<Location | null>(null);
  const [picker, setPicker] = useState<'pickup' | 'drop' | null>(null);
  const [date, setDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [time, setTime] = useState('08:00');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rideId, setRideId] = useState('');

  useEffect(() => {
    api.get<{ subscriptions: Pass[] }>('/customer/subscriptions').then((res) => {
      const active = (res.data?.subscriptions || []).filter((pass) => pass.subscriptionType === 'FLEXY' && pass.status === 'ACTIVE');
      setPasses(active); setSelectedPass(active[0]?._id || '');
    }).catch((reason) => setError(reason.message || 'Could not load your passes.'));
    api.get<{ pickupLocation?: Location; dropLocation?: Location }>('/customer/profile').then((res) => {
      if (res.data?.pickupLocation?.address) setPickup(res.data.pickupLocation);
      if (res.data?.dropLocation?.address) setDrop(res.data.dropLocation);
    }).catch(() => {});
  }, []);

  const active = passes.find((pass) => pass._id === selectedPass);

  async function schedule(event: React.FormEvent) {
    event.preventDefault(); setError('');
    if (!pickup || !drop || !active) { setError('Choose a pass, pickup and destination.'); return; }
    const pickupAt = new Date(`${date}T${time}:00`);
    if (pickupAt.getTime() < Date.now() + 15 * 60 * 1000) { setError('Choose a pickup at least 15 minutes from now.'); return; }
    setLoading(true);
    try {
      const res = await api.post<{ ride: { _id: string }; tripsRemaining: number }>('/customer/flexy-rides', {
        subscriptionId: active._id, pickupLocation: pickup, dropLocation: drop,
        scheduledPickupAt: pickupAt.toISOString(),
      });
      setRideId(res.data.ride._id);
      setPasses((previous) => previous.map((pass) => pass._id === active._id ? { ...pass, tripsRemaining: res.data.tripsRemaining } : pass));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not schedule this trip.'); }
    finally { setLoading(false); }
  }

  return <div className="flow-page">
    <div className="flow-hero"><div><span className="flow-eyebrow">Commuto · Flexy pass</span><h1>Schedule a Flexy ride</h1><p>Choose any pickup and destination. One ride uses one trip from your monthly pass.</p></div><div className="flow-hero-icon"><Ticket size={34} /></div></div>
    <div className="flow-card" style={{ maxWidth: 680, margin: '20px auto' }}>
      {rideId ? <div className="flow-success"><span className="flow-success-icon"><Check size={28} /></span><h2>Ride scheduled</h2><p className="flow-muted">We will look for a driver near pickup time. Your pass now has {active?.tripsRemaining ?? 0} trips left.</p><p className="flow-ticket-code">Booking ID: {rideId}</p><div className="flow-actions"><Link href="/customer/my-trips" className="flow-primary">View my trips <ArrowRight size={16} /></Link><button className="flow-secondary" onClick={() => setRideId('')}>Schedule another</button></div></div> : <form onSubmit={schedule}>
        {!passes.length ? <div className="flow-status">No active Flexy pass. <Link href="/customer/subscribe?model=FLEXY">Buy a 20 or 30 trip pass</Link> to schedule rides.</div> : <>
          <h2>Your pass</h2><div className="flow-options">{passes.map((pass) => <button type="button" key={pass._id} className={`flow-option ${selectedPass === pass._id ? 'selected' : ''}`} onClick={() => setSelectedPass(pass._id)}><span className="flow-option-icon"><Ticket size={18} /></span><span><strong>{pass.tripsRemaining ?? 0} of {pass.tripAllowance ?? 0} trips left</strong><small>Valid until {new Date(pass.endDate).toLocaleDateString('en-IN')}</small></span></button>)}</div>
          <h2 style={{ marginTop: 20 }}>This ride</h2><p className="flow-muted">Your second trip can start from your office or anywhere else. Pick each route separately.</p>
          <button type="button" className="flow-option" onClick={() => setPicker('pickup')} style={{ width: '100%', marginTop: 12 }}><span className="flow-option-icon"><MapPin size={18} /></span><span><strong>Pickup</strong><small>{pickup?.address || 'Choose pickup location'}</small></span></button>
          <button type="button" className="flow-option" onClick={() => setPicker('drop')} style={{ width: '100%', marginTop: 10 }}><span className="flow-option-icon"><MapPin size={18} /></span><span><strong>Destination</strong><small>{drop?.address || 'Choose destination'}</small></span></button>
          <div className="booking-schedule-layout"><BookingCalendar title="Select pickup date" dates={date ? [date] : []} onDatesChange={(dates) => setDate(dates[0] || '')} /><div className="booking-schedule-side"><section className="booking-schedule-panel"><h3><Clock3 size={18} /> Pickup time</h3><label>Choose pickup time<input type="time" value={time} onChange={(event) => setTime(event.target.value)} required /></label><p className="booking-schedule-note">Request at least 15 minutes before travel. Each booking uses one trip from your pass.</p></section></div></div>
          <p className="flow-note">Payment is covered by your pass. There is no fare to pay after this ride.</p>
          {error && <p className="flow-error" role="alert">{error}</p>}
          <button className="flow-primary" type="submit" disabled={loading || !active || !active.tripsRemaining} style={{ width: '100%', justifyContent: 'center', marginTop: 16 }}>{loading ? 'Scheduling…' : 'Use 1 trip and schedule ride'} <ArrowRight size={16} /></button>
        </>}
      </form>}
    </div>
    {picker && <LocationSelector type={picker} initialAddress={picker === 'pickup' ? pickup?.address : drop?.address} initialCoordinates={picker === 'pickup' ? pickup?.coordinates : drop?.coordinates} onLocationSelect={(location) => { if (picker === 'pickup') setPickup(location); else setDrop(location); setPicker(null); }} onCancel={() => setPicker(null)} />}
  </div>;
}
