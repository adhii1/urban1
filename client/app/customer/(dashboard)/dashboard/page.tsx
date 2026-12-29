'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Bell, BriefcaseBusiness, BusFront, CarFront, House, MapPin, Navigation, Star } from 'lucide-react';
import { api } from '@/lib/api/client';
import { CustomerAction, CustomerSurface } from '@/components/customer/CustomerPrimitives';

type DashboardBooking = {
  _id?: string;
  pickupTime?: string;
  pickupLocation?: { address?: string };
  dropLocation?: { address?: string };
};
type DashboardTrip = {
  serviceDate?: string;
  tripDate?: string;
  pickupTime?: string;
  status?: string;
};
type ActiveRide = {
  _id: string;
  status: string;
  pickupLocation?: { address?: string };
  dropLocation?: { address?: string };
  acceptedDriverId?: { name?: string; vehicleNumber?: string };
  pickupEtaMinutes?: number;
};

const services = [
  { id: 'shuttle', title: 'Shuttle', description: 'Reserve a seat on a fixed route.', image: '/mobility-shuttle.jpg', icon: BusFront, href: '/customer/shuttle', action: 'Find a shuttle' },
  { id: 'commuto', title: 'Commuto', description: 'Set up your home-to-office ride.', image: '/mobility-commuto.jpg', icon: BriefcaseBusiness, href: '/customer/subscribe', action: 'View plans' },
  { id: 'cab', title: 'Cab Service', description: 'Request a cab for your next trip.', image: '/mobility-hero.jpg', icon: CarFront, href: '/customer/book-ride', action: 'Book a cab' },
] as const;

export default function CustomerDashboardPage() {
  const [booking, setBooking] = useState<DashboardBooking | null>(null);
  const [activeRide, setActiveRide] = useState<ActiveRide | null>(null);
  const [nextTrip, setNextTrip] = useState<DashboardTrip | null>(null);
  const [loadingTrip, setLoadingTrip] = useState(true);

  useEffect(() => {
    let mounted = true;
    Promise.allSettled([
      api.get<DashboardBooking>('/booking'),
      api.get<DashboardTrip[] | { trips?: DashboardTrip[] }>('/customer/trips?page=1&limit=20'),
      api.get<ActiveRide | null>('/rides/active'),
    ]).then(([bookingResult, tripsResult, activeRideResult]) => {
      if (!mounted) return;
      if (bookingResult.status === 'fulfilled') setBooking(bookingResult.value.data);
      if (activeRideResult.status === 'fulfilled') setActiveRide(activeRideResult.value.data);
      if (tripsResult.status === 'fulfilled') {
        const payload = tripsResult.value.data;
        const trips = Array.isArray(payload) ? payload : payload?.trips ?? [];
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const upcoming = trips.filter((trip) => {
          const when = new Date(trip.serviceDate || trip.tripDate || 0).getTime();
          return Number.isFinite(when) && when >= startOfToday.getTime() && !['COMPLETED', 'CANCELLED'].includes(trip.status || '');
        }).sort((a, b) => new Date(a.serviceDate || a.tripDate || 0).getTime() - new Date(b.serviceDate || b.tripDate || 0).getTime());
        setNextTrip(upcoming[0] || null);
      }
      setLoadingTrip(false);
    });
    return () => { mounted = false; };
  }, []);

  return <div className="customer-home">
    <section className="home-hero" aria-labelledby="home-hero-title">
      <div className="home-hero-copy">
        <h1 id="home-hero-title">Where to next?</h1>
        <p>Book a cab, reserve a shuttle seat, or set up your work commute.</p>
        <CustomerAction asChild className="home-hero-search"><Link href="/customer/book-ride"><Navigation size={20} /><span>Book a cab</span><ArrowRight size={20} /></Link></CustomerAction>
      </div>
      <div className="home-hero-photo"><Image src="/mobility-hero.jpg" alt="Passenger boarding a cab on a city street" fill priority sizes="(max-width: 760px) 100vw, 44vw" /></div>
    </section>

    {activeRide && <section className="home-active-ride" aria-label="Active cab ride">
      <span className="home-active-ride-icon"><CarFront size={22} /></span>
      <span className="home-active-ride-copy"><small>{activeRide.status.replaceAll('_', ' ')}</small><strong>{activeRide.acceptedDriverId?.name ? `${activeRide.acceptedDriverId.name} · ${activeRide.acceptedDriverId.vehicleNumber || 'Driver assigned'}` : 'Finding your driver'}</strong><span>{activeRide.pickupLocation?.address || 'Pickup'} → {activeRide.dropLocation?.address || 'Destination'}</span></span>
      <Link className="home-active-ride-action" href={`/customer/track/${activeRide._id}`}><Navigation size={17} /> Track live <ArrowRight size={17} /></Link>
    </section>}

    <section id="services" className="home-services" aria-labelledby="home-services-title">
      <div className="home-section-heading"><div><h2 id="home-services-title">Choose your ride</h2></div></div>
      <div className="home-service-grid">
        {services.map((service) => {
          const Icon = service.icon;
          return <CustomerSurface asChild key={service.id} className={`home-service-card home-service-card-${service.id}`}><Link href={service.href} aria-label={`${service.action} with ${service.title}`}>
            <div className="home-service-photo"><Image src={service.image} alt="" fill sizes="(max-width: 760px) 100vw, 33vw" /></div>
            <div className="home-service-top"><span className="home-service-icon"><Icon size={22} /></span></div>
            <div className="home-service-summary"><div><h3>{service.title}</h3><p>{service.description}</p></div></div>
            <div className="home-service-action"><span>{service.action}</span><ArrowRight size={18} /></div>
          </Link></CustomerSurface>;
        })}
      </div>
    </section>

    <div className="home-shortcuts" aria-label="Quick links">
      <CustomerSurface asChild><Link href="/customer/profile"><House size={19} /><span><strong>Home</strong><small>{booking?.pickupLocation?.address || 'Save your pickup'}</small></span></Link></CustomerSurface>
      <CustomerSurface asChild><Link href="/customer/profile"><BriefcaseBusiness size={19} /><span><strong>Office</strong><small>{booking?.dropLocation?.address || 'Save your office'}</small></span></Link></CustomerSurface>
      <CustomerSurface asChild><Link href="/customer/my-trips"><MapPin size={19} /><span><strong>Trips</strong><small>Past and upcoming</small></span></Link></CustomerSurface>
      <CustomerSurface asChild><Link href="/customer/profile"><Star size={19} /><span><strong>Saved</strong><small>Manage places</small></span></Link></CustomerSurface>
    </div>

    <section className="home-mobility" aria-labelledby="home-mobility-title">
      <div className="home-section-heading"><div><span className="home-section-kicker">YOUR JOURNEYS</span><h2 id="home-mobility-title">My mobility</h2></div><CustomerAction asChild tone="quiet" className="home-section-link"><Link href="/customer/my-trips">See all <ArrowRight size={16} /></Link></CustomerAction></div>
      <CustomerSurface asChild className="home-mobility-card"><Link href="/customer/my-trips"><span className="home-mobility-icon"><Bell size={19} /></span><span className="home-mobility-text"><strong>{loadingTrip ? 'Checking your next trip…' : nextTrip ? 'Your next trip is coming up' : booking?._id ? 'Your commute is set' : 'Ready when you are'}</strong><small>{nextTrip ? `${new Date(nextTrip.serviceDate || nextTrip.tripDate || 0).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · ${nextTrip.pickupTime || 'Scheduled'} · ${nextTrip.status || 'Scheduled'}` : booking?._id ? `${booking.pickupTime || '08:00'} pickup` : 'Your tickets, rides and passes in one place.'}</small></span><ArrowRight size={18} /></Link></CustomerSurface>
    </section>
  </div>;
}
