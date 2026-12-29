import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, BriefcaseBusiness, BusFront, CarFront } from 'lucide-react';
import { CustomerSurface } from '@/components/customer/CustomerPrimitives';

const services = [
  { id: 'shuttle', title: 'Shuttle', description: 'Reserve a seat on a fixed route.', image: '/mobility-shuttle.jpg', icon: BusFront, href: '/customer/shuttle', action: 'Find a shuttle' },
  { id: 'commuto', title: 'Commuto', description: 'Set up your home-to-office ride.', image: '/mobility-commuto.jpg', icon: BriefcaseBusiness, href: '/customer/subscribe', action: 'View plans' },
  { id: 'cab', title: 'Cab Service', description: 'Request a cab for your next trip.', image: '/mobility-hero.jpg', icon: CarFront, href: '/customer/book-ride', action: 'Book a cab' },
] as const;

export default function ExplorePage() {
  return <div className="customer-home customer-explore">
    <div className="home-section-heading"><div><h1>Choose your ride</h1><p>Pick a service to continue.</p></div></div>
    <div className="home-service-grid">
      {services.map((service) => {
        const Icon = service.icon;
        return <CustomerSurface asChild key={service.title} className={`home-service-card home-service-card-${service.id}`}><Link href={service.href} aria-label={`${service.action} with ${service.title}`}>
          <div className="home-service-photo"><Image src={service.image} alt="" fill sizes="(max-width: 760px) 100vw, 33vw" /></div>
          <div className="home-service-top"><span className="home-service-icon"><Icon size={22} /></span></div>
          <div className="home-service-summary"><div><h2>{service.title}</h2><p>{service.description}</p></div></div>
          <div className="home-service-action"><span>{service.action}</span><ArrowRight size={18} /></div>
        </Link></CustomerSurface>;
      })}
    </div>
  </div>;
}
