'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import QRCode from 'qrcode';
import { ArrowLeft, ArrowRight, BusFront, CalendarDays, Check, Clock3, MapPin, QrCode, ShieldCheck, Ticket } from 'lucide-react';
import { api } from '@/lib/api/client';
import { useCustomerStore } from '@/stores/customerStore';
import BookingCalendar from '@/components/customer/BookingCalendar';
import { CustomerAction, CustomerChoice, CustomerSurface } from '@/components/customer/CustomerPrimitives';

type Stop = { stopId: string; stopName: string; sequenceOrder: number };
type Route = { _id: string; name: string; startLocation: string; endLocation: string; stops: Stop[] };
type Departure = { time: string; fare: number; capacity: number; takenSeats: number[]; departed: boolean };
type TicketData = { _id: string; ticketCode: string; travelDate: string; departureTime: string; fromStopName: string; toStopName: string; seatNumber: number; passengerName: string; fare: number; direction: string };
const LABELS = ['Journey', 'Route & dates', 'Available buses', 'Choose a seat', 'Passenger', 'Review & pay', 'Ticket'];
const today = () => new Date().toLocaleDateString('en-CA');
const nextServiceDate = () => {
  const clock = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
  return new Date(Date.now() + (clock >= '08:30' ? 86400000 : 0)).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
};

export default function ShuttleBookingPage() {
  const { userName, mobileNumber } = useCustomerStore();
  const [step, setStep] = useState(0);
  const [roundTrip, setRoundTrip] = useState(false);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [routeId, setRouteId] = useState('');
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [travelDate, setTravelDate] = useState(nextServiceDate());
  const [returnDate, setReturnDate] = useState(nextServiceDate());
  const [departures, setDepartures] = useState<Departure[]>([]);
  const [returnDepartures, setReturnDepartures] = useState<Departure[]>([]);
  const [departureTime, setDepartureTime] = useState('');
  const [returnDepartureTime, setReturnDepartureTime] = useState('');
  const [seatNumber, setSeatNumber] = useState<number | null>(null);
  const [passengerName, setPassengerName] = useState(userName || '');
  const [passengerPhone, setPassengerPhone] = useState(mobileNumber || '');
  const [tickets, setTickets] = useState<TicketData[]>([]);
  const [qrCodes, setQrCodes] = useState<Record<string, string>>({});
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [shuttlePass, setShuttlePass] = useState<{ startDate: string; endDate: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const route = routes.find((item) => item._id === routeId);
  const stops = [...(route?.stops || [])].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  const from = stops.find((item) => item.stopId === fromId);
  const to = stops.find((item) => item.stopId === toId);
  const selectedDeparture = departures.find((item) => item.time === departureTime);
  const selectedReturn = returnDepartures.find((item) => item.time === returnDepartureTime);
  const passCoversTrip = shuttlePass && new Date(shuttlePass.startDate) <= new Date(`${travelDate}T00:00:00Z`)
    && new Date(shuttlePass.endDate) > new Date(`${roundTrip ? returnDate : travelDate}T00:00:00Z`);
  const fare = passCoversTrip ? 0 : (selectedDeparture?.fare || 80) * (roundTrip ? 2 : 1);
  const seatsTaken = new Set([...(selectedDeparture?.takenSeats || []), ...(roundTrip ? selectedReturn?.takenSeats || [] : [])]);

  useEffect(() => {
    api.get<Route[]>('/shuttle/routes').then((res) => setRoutes(res.data || [])).catch((err) => setError(err.message));
    api.get<{ balance: number }>('/wallet').then((res) => setWalletBalance(res.data.balance)).catch(() => {});
    api.get<{ subscriptions: { subscriptionType: string; isPass?: boolean; status: string; startDate: string; endDate: string }[] }>('/customer/subscriptions').then((res) => setShuttlePass((res.data?.subscriptions || []).find((item) => item.subscriptionType === 'SHUTTLE' && item.isPass && item.status === 'ACTIVE') || null)).catch(() => {});
  }, []);

  const loadDepartures = async () => {
    if (!route || !from || !to || from.sequenceOrder >= to.sequenceOrder) { setError('Choose a route and two stops in travel order.'); return; }
    if (returnDate < travelDate && roundTrip) { setError('Return date must be on or after departure.'); return; }
    setError(''); setLoading(true);
    try {
      const outward = await api.get<{ departures: Departure[] }>(`/shuttle/departures?routeId=${routeId}&date=${travelDate}&direction=OUTBOUND`);
      const inward = roundTrip ? await api.get<{ departures: Departure[] }>(`/shuttle/departures?routeId=${routeId}&date=${returnDate}&direction=RETURN`) : null;
      setDepartures(outward.data.departures);
      setReturnDepartures(inward?.data.departures || []);
      setDepartureTime(''); setReturnDepartureTime(''); setSeatNumber(null);
      setStep(2);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not check departures.'); }
    finally { setLoading(false); }
  };

  const book = async () => {
    if (!route || !seatNumber || !departureTime) return;
    if (roundTrip && returnDate === travelDate && returnDepartureTime <= departureTime) {
      setError('Return departure must be later than the outward departure.');
      return;
    }
    setError(''); setLoading(true);
    try {
      const res = await api.post<{ tickets: TicketData[]; amount: number }>('/shuttle/tickets', {
        routeId, travelDate, departureTime, fromStopId: fromId, toStopId: toId,
        seatNumber, passengerName: passengerName.trim(), passengerPhone: passengerPhone.trim(),
        ...(roundTrip ? { returnDate, returnDepartureTime } : {}),
      });
      setTickets(res.data.tickets);
      const images = await Promise.all(res.data.tickets.map(async (item) => [item._id, await QRCode.toDataURL(item.ticketCode, { width: 220, margin: 1 })] as const));
      setQrCodes(Object.fromEntries(images));
      setWalletBalance((balance) => balance === null ? null : balance - res.data.amount);
      setStep(6);
    } catch (err) { setError(err instanceof Error ? err.message : 'Booking failed.'); }
    finally { setLoading(false); }
  };

  return <div className="flow-page">
    <div className="flow-hero"><div><span className="flow-eyebrow">Fixed routes · reserved seat</span><h1>Book your Shuttle</h1><p>Choose your stops, bus, seat and travel date. Your QR ticket is ready after booking.</p><CustomerAction asChild tone="secondary" className="uc-shuttle-pass-link"><Link href="/customer/shuttle/pass">{shuttlePass ? 'View shuttle pass' : 'Get a monthly shuttle pass'} <ArrowRight size={16} /></Link></CustomerAction></div><div className="flow-hero-visual"><Image src="/mobility-shuttle.jpg" alt="Commuters boarding a city shuttle" fill sizes="220px" /></div></div>
    <div className="flow-steps" aria-label="Shuttle booking steps">{LABELS.map((label, index) => <div key={label} className={`flow-step ${step === index ? 'active' : index < step ? 'done' : ''}`}><span>{index < step ? <Check size={11} /> : index + 1}</span>{label}</div>)}</div>
    <div className="flow-layout">
      <CustomerSurface asChild><section className="flow-card">
        {step === 0 && <><h2>How are you travelling?</h2><p className="flow-muted">Reserve a seat for one journey or an outward and return journey.</p><div className="flow-options two"><CustomerChoice selected={!roundTrip} onClick={() => setRoundTrip(false)} icon={<ArrowRight size={19} />} title="One way" description="One bus, one date" /><CustomerChoice selected={roundTrip} onClick={() => setRoundTrip(true)} icon={<ArrowLeft size={19} />} title="Round trip" description="Reserve your return seat too" /></div><div className="flow-actions"><CustomerAction className="flow-primary" onClick={() => setStep(1)}>Continue <ArrowRight size={16} /></CustomerAction></div></>}
        {step === 1 && <><h2>Select your route</h2><p className="flow-muted">Choose boarding and destination stops, then pick your travel dates.</p><label className="flow-label" htmlFor="shuttle-route">Route</label><select id="shuttle-route" className="flow-select" value={routeId} onChange={(event) => { setRouteId(event.target.value); setFromId(''); setToId(''); }}><option value="">Choose a route</option>{routes.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select>{routes.length === 0 && <p className="flow-note">No active routes are available yet.</p>}<div className="flow-field-row"><div><label className="flow-label" htmlFor="shuttle-from">Board at</label><select id="shuttle-from" className="flow-select" value={fromId} onChange={(event) => setFromId(event.target.value)}><option value="">Choose stop</option>{stops.slice(0, -1).map((stop) => <option key={stop.stopId} value={stop.stopId}>{stop.stopName}</option>)}</select></div><div><label className="flow-label" htmlFor="shuttle-to">Get off at</label><select id="shuttle-to" className="flow-select" value={toId} onChange={(event) => setToId(event.target.value)}><option value="">Choose stop</option>{stops.filter((stop) => !from || stop.sequenceOrder > from.sequenceOrder).map((stop) => <option key={stop.stopId} value={stop.stopId}>{stop.stopName}</option>)}</select></div></div><div className="booking-schedule-layout"><BookingCalendar title="Travel date" dates={travelDate ? [travelDate] : []} onDatesChange={(dates) => { setTravelDate(dates[0] || ''); if (dates[0] && returnDate < dates[0]) setReturnDate(dates[0]); }} minDate={today()} />{roundTrip && <BookingCalendar title="Return date" dates={returnDate ? [returnDate] : []} onDatesChange={(dates) => setReturnDate(dates[0] || '')} minDate={travelDate || today()} />}</div><div className="flow-actions"><button className="flow-secondary" onClick={() => setStep(0)}>Back</button><button className="flow-primary" disabled={loading || !routeId || !fromId || !toId || !travelDate} onClick={loadDepartures}>{loading ? 'Checking…' : 'Search buses'} <ArrowRight size={16} /></button></div></>}
        {step === 2 && <><h2>Available buses</h2><p className="flow-muted">Select an outward departure{roundTrip ? ' and a return departure' : ''}. Each bus has 16 reservable seats.</p><h3>{travelDate} · {from?.stopName} to {to?.stopName}</h3><div className="flow-options">{departures.map((departure, index) => <button key={departure.time} className={`flow-option ${departureTime === departure.time ? 'selected' : ''}`} disabled={departure.departed || departure.takenSeats.length >= departure.capacity} onClick={() => { setDepartureTime(departure.time); setSeatNumber(null); }}><span className="flow-option-icon"><BusFront size={19} /></span><span><strong>UC · {String(index + 1).padStart(2, '0')} &nbsp; {departure.time} · ₹{departure.fare}</strong><small>{departure.departed ? 'Departed' : `${departure.capacity - departure.takenSeats.length} seats left`} · {route?.name}</small></span></button>)}</div>{roundTrip && <><h3>{returnDate} · {to?.stopName} to {from?.stopName}</h3><div className="flow-options">{returnDepartures.map((departure, index) => <button key={departure.time} className={`flow-option ${returnDepartureTime === departure.time ? 'selected' : ''}`} disabled={departure.departed || departure.takenSeats.length >= departure.capacity} onClick={() => { setReturnDepartureTime(departure.time); setSeatNumber(null); }}><span className="flow-option-icon"><BusFront size={19} /></span><span><strong>UC · {String(index + 1).padStart(2, '0')} &nbsp; {departure.time} · ₹{departure.fare}</strong><small>{departure.departed ? 'Departed' : `${departure.capacity - departure.takenSeats.length} seats left`}</small></span></button>)}</div></>}<div className="flow-actions"><button className="flow-secondary" onClick={() => setStep(1)}>Back</button><button className="flow-primary" disabled={!departureTime || (roundTrip && !returnDepartureTime)} onClick={() => setStep(3)}>Choose seat <ArrowRight size={16} /></button></div></>}
        {step === 3 && <><h2>Choose your seat</h2><p className="flow-muted">The same seat is reserved on both buses for a round trip. Grey seats are already taken.</p><div className="flow-seat-grid">{Array.from({ length: 16 }, (_, index) => <button key={index} disabled={seatsTaken.has(index + 1)} className={`flow-seat ${seatNumber === index + 1 ? 'selected' : ''}`} onClick={() => setSeatNumber(index + 1)} aria-label={`Seat ${index + 1}${seatsTaken.has(index + 1) ? ', taken' : ''}`}>{index + 1}</button>)}</div><div className="flow-actions"><button className="flow-secondary" onClick={() => setStep(2)}>Back</button><button className="flow-primary" disabled={!seatNumber} onClick={() => setStep(4)}>Continue <ArrowRight size={16} /></button></div></>}
        {step === 4 && <><h2>Passenger details</h2><p className="flow-muted">Add the name and phone number that will appear on the ticket.</p><label className="flow-label" htmlFor="shuttle-name">Full name</label><input id="shuttle-name" className="flow-input" value={passengerName} onChange={(event) => setPassengerName(event.target.value)} maxLength={100} /><label className="flow-label" htmlFor="shuttle-phone">Mobile number</label><input id="shuttle-phone" className="flow-input" value={passengerPhone} onChange={(event) => setPassengerPhone(event.target.value)} inputMode="numeric" maxLength={10} /><div className="flow-actions"><button className="flow-secondary" onClick={() => setStep(3)}>Back</button><button className="flow-primary" disabled={!passengerName.trim() || !/^\d{10}$/.test(passengerPhone)} onClick={() => setStep(5)}>Review booking <ArrowRight size={16} /></button></div></>}
        {step === 5 && <><h2>Review & pay</h2><p className="flow-muted">Check the details before reserving your seat.</p><div className="flow-summary-row"><span>Passenger</span><strong>{passengerName}</strong></div><div className="flow-summary-row"><span>Outward</span><strong>{travelDate} · {departureTime}</strong></div>{roundTrip && <div className="flow-summary-row"><span>Return</span><strong>{returnDate} · {returnDepartureTime}</strong></div>}<div className="flow-summary-row"><span>Route</span><strong>{from?.stopName} → {to?.stopName}</strong></div><div className="flow-summary-row"><span>Seat</span><strong>{seatNumber}</strong></div><div className="flow-summary-row"><span>Payment</span><strong>{passCoversTrip ? 'Shuttle pass · included' : `Wallet · ₹${walletBalance ?? '—'} balance`}</strong></div><div className="flow-total"><span>Total</span><strong>₹{fare}</strong></div>{walletBalance !== null && walletBalance < fare && <p className="flow-error">You need ₹{fare - walletBalance} more. <Link className="flow-inline-link" href="/customer/wallet">Add money</Link></p>}<div className="flow-actions"><button className="flow-secondary" onClick={() => setStep(4)}>Back</button><button className="flow-primary" disabled={loading || (walletBalance !== null && walletBalance < fare)} onClick={book}>{loading ? 'Booking…' : fare === 0 ? 'Reserve with pass' : `Pay ₹${fare} & book`} <ShieldCheck size={16} /></button></div></>}
        {step === 6 && <div className="flow-success"><span className="flow-success-icon"><Check size={31} /></span><h2>Seat booked!</h2><p className="flow-muted">Your digital ticket is ready. Show the QR code when boarding.</p>{tickets.map((ticket) => <div key={ticket._id} className="flow-ticket"><div className="flow-ticket-code">{ticket.ticketCode}</div><p className="flow-note">{ticket.direction === 'RETURN' ? 'Return' : 'Outward'} · {ticket.travelDate} · {ticket.departureTime}</p>{qrCodes[ticket._id] && <Image unoptimized width={180} height={180} src={qrCodes[ticket._id]} alt={`QR ticket ${ticket.ticketCode}`} />}<div className="flow-summary-row"><span>From</span><strong>{ticket.fromStopName}</strong></div><div className="flow-summary-row"><span>To</span><strong>{ticket.toStopName}</strong></div><div className="flow-summary-row"><span>Seat</span><strong>{ticket.seatNumber}</strong></div></div>)}<p className="flow-note">Live bus location will appear when tracking is connected to this service.</p><div className="flow-actions"><Link className="flow-primary" href="/customer/dashboard">Done</Link><Link className="flow-secondary" href="/customer/shuttle/tickets">My tickets</Link></div></div>}
        {error && <p className="flow-error" role="alert">{error}</p>}
      </section></CustomerSurface>
      {step < 6 && <aside className="flow-card flow-summary"><h3><Ticket size={16} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 6 }} /> Your shuttle trip</h3><div className="flow-summary-row"><span>Journey</span><strong>{roundTrip ? 'Round trip' : 'One way'}</strong></div><div className="flow-summary-row"><span>Route</span><strong>{route?.name || 'Choose route'}</strong></div><div className="flow-summary-row"><span><MapPin size={12} style={{ display: 'inline' }} /> Board</span><strong>{from?.stopName || '—'}</strong></div><div className="flow-summary-row"><span>Destination</span><strong>{to?.stopName || '—'}</strong></div><div className="flow-summary-row"><span><CalendarDays size={12} style={{ display: 'inline' }} /> Date</span><strong>{travelDate}</strong></div><div className="flow-summary-row"><span><Clock3 size={12} style={{ display: 'inline' }} /> Departure</span><strong>{departureTime || '—'}</strong></div><div className="flow-summary-row"><span>Seat</span><strong>{seatNumber || '—'}</strong></div><div className="flow-total"><span>Fare</span><strong>₹{fare}</strong></div><p className="flow-note"><QrCode size={13} style={{ display: 'inline' }} /> Your QR ticket is issued after the seat is reserved.</p></aside>}
    </div>
  </div>;
}
