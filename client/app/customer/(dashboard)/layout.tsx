'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, Compass, Home, Ticket, User, WalletCards } from 'lucide-react';
import CustomerBrand from '@/components/customer/CustomerBrand';
import { api, ApiError } from '@/lib/api/client';
import { useCustomerTripSync } from '@/lib/hooks/useCustomerTripSync';
import { useCustomerStore } from '@/stores/customerStore';

export default function CustomerDashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const isImmersive = pathname === '/customer/book-ride' || pathname.startsWith('/customer/track/');
  const { isLoggedIn, logout, setUserInfo } = useCustomerStore();
  const hydrated = useSyncExternalStore(
    (notify) => useCustomerStore.persist?.onFinishHydration(notify) ?? (() => {}),
    () => useCustomerStore.persist?.hasHydrated() ?? true,
    () => false,
  );
  const [validated, setValidated] = useState(false);
  useCustomerTripSync();

  useEffect(() => {
    if (!hydrated) return;
    if (!isLoggedIn) {
      router.replace('/customer');
      return;
    }

    let cancelled = false;
    api.get<{ id: string; phone: string; role: string; name: string; hasCustomPassword: boolean }>('/auth/me')
      .then((response) => {
        if (cancelled) return;
        const user = response.data;
        if (user.role.toLowerCase() !== 'customer') {
          logout();
          router.replace('/customer');
          return;
        }
        setUserInfo({ userName: user.name, mobileNumber: user.phone, userRole: user.role, userId: user.id, hasCustomPassword: user.hasCustomPassword });
        setValidated(true);
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          logout();
          router.replace('/customer');
        } else setValidated(true);
      });

    return () => { cancelled = true; };
  }, [hydrated, isLoggedIn, logout, router, setUserInfo]);

  const navItems = [
    { href: '/customer/dashboard', icon: Home, label: 'Home' },
    { href: '/customer/explore', icon: Compass, label: 'Explore' },
    { href: '/customer/my-trips', icon: Ticket, label: 'My Mobility' },
    { href: '/customer/wallet', icon: WalletCards, label: 'Wallet' },
    { href: '/customer/profile', icon: User, label: 'Profile' },
  ];

  if (!hydrated || !isLoggedIn || !validated) {
    return <div className="dashboard-body" style={{ display: 'grid', minHeight: '100vh', placeItems: 'center' }}><p style={{ color: '#334155', fontSize: '14px' }}>Loading your commute…</p></div>;
  }

  return (
    <div className={`dashboard-body ${pathname === '/customer/book-ride' ? 'dashboard-body-cab' : ''} ${pathname.startsWith('/customer/track/') ? 'dashboard-body-track' : ''}`}>
      {!isImmersive && <header className="dashboard-header">
        <div className="container dashboard-header-container">
          <CustomerBrand href="/customer/dashboard" />
          <nav className="dashboard-header-nav" aria-label="Customer sections">
            {navItems.slice(0, 4).map((item) => <Link key={item.href} href={item.href} className={pathname === item.href ? 'active' : ''}>{item.label === 'My Mobility' ? 'Trips' : item.label}</Link>)}
          </nav>
          <div className="dashboard-header-actions">
            <Link href="/customer/notifications" className="btn-notification" aria-label="Open notifications"><Bell size={21} /><span className="notification-dot" /></Link>
            <Link href="/customer/profile" className="btn-notification" aria-label="Open profile"><User size={19} /></Link>
          </div>
        </div>
      </header>}
      <main className={pathname.startsWith('/customer/track/') ? 'track-main' : `dashboard-main container ${['/customer/dashboard', '/customer/explore'].includes(pathname) ? 'dashboard-main-home' : ''} ${['/customer/shuttle', '/customer/subscribe', '/customer/book-ride'].includes(pathname) ? 'dashboard-main-flow' : ''} ${pathname === '/customer/book-ride' ? 'dashboard-main-cab' : ''}`}>{children}</main>
      {!isImmersive && <nav className="bottom-nav" aria-label="Customer navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return <Link key={item.href} href={item.href} className={`nav-item ${active ? 'active' : ''}`}>
            <Icon size={21} />
            <span>{item.label}</span>
          </Link>;
        })}
      </nav>}
    </div>
  );
}
