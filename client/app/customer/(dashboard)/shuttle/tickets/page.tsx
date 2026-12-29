'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import QRCode from 'qrcode';
import { BusFront, CalendarDays, Clock3, MapPin, QrCode, Ticket } from 'lucide-react';
import { api } from '@/lib/api/client';
import DriverMap from '@/components/shared/DriverMap';

type TrackingData = { live: boolean; driver: { name: string; vehicleNumber: string; coordinates: [number, number]; updatedAt: string } | null; pickup: [number, number] | null; drop: [number, number] | null };
type ShuttleTicket = { _id: string; ticketCode: string; travelDate: string; departureTime: string; direction: string; fromStopName: string; toStopName: string; seatNumber: number; passengerName: string; fare: number; status: string; boardedAt?: string };

export default function ShuttleTicketsPage() {
  const [tickets, setTickets] = useState<ShuttleTicket[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [qrUrl, setQrUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tracking, setTracking] = useState<{ id: string; data: TrackingData } | null>(null);
  useEffect(() => {
    api.get<ShuttleTicket[]>('/shuttle/tickets').then((res) => { setTickets(res.data || []); setSelected(res.data?.[0]?._id || null); }).catch((err) => setError(err.message)).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    const ticket = tickets.find((item) => item._id === selected);
    if (!ticket) return;
    QRCode.toDataURL(ticket.ticketCode, { width: 240, margin: 1 }).then(setQrUrl).catch(() => setQrUrl(''));
  }, [tickets, selected]);
  const ticket = tickets.find((item) => item._id === selected);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    const load = () => api.get<TrackingData>(`/shuttle/tickets/${selected}/tracking`).then((res) => { if (active) setTracking({ id: selected, data: res.data }); }).catch(() => { if (active) setTracking(null); });
    load();
    const interval = window.setInterval(load, 15000);
    return () => { active = false; window.clearInterval(interval); };
  }, [selected]);

  return <div className="flow-page"><div className="flow-hero"><div><span className="flow-eyebrow">Shuttle · digital boarding</span><h1>Your tickets</h1><p>Open a ticket and show its QR code when you board.</p></div><div className="flow-hero-icon"><Ticket size={34} /></div></div><div className="flow-layout"><section className="flow-card"><h2>Upcoming & recent rides</h2>{loading && <p className="flow-loading">Loading your tickets…</p>}{error && <p className="flow-error">{error}</p>}{!loading && !error && tickets.length === 0 && <><p className="flow-muted">No shuttle tickets yet.</p><Link href="/customer/shuttle" className="flow-primary">Book a seat</Link></>}<div className="flow-options" style={{ marginTop: 18 }}>{tickets.map((item) => <button key={item._id} className={`flow-option ${item._id === selected ? 'selected' : ''}`} onClick={() => setSelected(item._id)}><span className="flow-option-icon"><BusFront size={18} /></span><span><strong>{item.fromStopName} → {item.toStopName}</strong><small>{item.travelDate} · {item.departureTime} · Seat {item.seatNumber} · {item.direction === 'RETURN' ? 'Return' : 'Outward'}</small></span></button>)}</div></section><aside className="flow-card flow-summary">{ticket ? <><h3><QrCode size={17} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 6 }} /> Boarding ticket</h3><div className="flow-ticket-code">{ticket.ticketCode}</div>{ticket.boardedAt && <div className="flow-status" style={{ marginTop: 12 }}>Boarded · {new Date(ticket.boardedAt).toLocaleTimeString('en-IN')}</div>}{qrUrl && <Image unoptimized width={190} height={190} src={qrUrl} alt={`QR ticket ${ticket.ticketCode}`} style={{ display: 'block', margin: '15px auto' }} />}<div className="flow-summary-row"><span>Passenger</span><strong>{ticket.passengerName}</strong></div><div className="flow-summary-row"><span><MapPin size={12} style={{ display: 'inline' }} /> From</span><strong>{ticket.fromStopName}</strong></div><div className="flow-summary-row"><span>To</span><strong>{ticket.toStopName}</strong></div><div className="flow-summary-row"><span><CalendarDays size={12} style={{ display: 'inline' }} /> Date</span><strong>{ticket.travelDate}</strong></div><div className="flow-summary-row"><span><Clock3 size={12} style={{ display: 'inline' }} /> Time</span><strong>{ticket.departureTime}</strong></div><div className="flow-summary-row"><span>Seat</span><strong>{ticket.seatNumber}</strong></div><div className="flow-summary-row"><span>Fare paid</span><strong>₹{ticket.fare}</strong></div><h3 style={{ marginTop: 20 }}>Live tracking</h3>{tracking?.id === ticket._id && tracking.data.live && tracking.data.driver && tracking.data.pickup && tracking.data.drop ? <><DriverMap driverLocation={{ coordinates: tracking.data.driver.coordinates }} pickupLocation={{ coordinates: tracking.data.pickup }} dropLocation={{ coordinates: tracking.data.drop }} height="220px" /><p className="flow-note">{tracking.data.driver.name} · {tracking.data.driver.vehicleNumber} · updated {new Date(tracking.data.driver.updatedAt).toLocaleTimeString('en-IN')}</p></> : <p className="flow-note">The route vehicle is not sharing a live location right now. Check again near departure.</p>}</> : <p className="flow-muted">Choose a ticket to see its QR code.</p>}</aside></div></div>;
}
