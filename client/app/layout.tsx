import type { Metadata } from 'next';
import { DM_Sans } from 'next/font/google';
import './globals.css';
import './css/style.css';
import './css/modal.css';
import './css/dashboard.css';
import './css/customer-home.css';
import './css/booking-flows.css';
import './css/tracking.css';
import './css/wallet.css';
import './css/settings.css';
import './css/digital-pass.css';
import './css/driver.css';
import './css/customer-refinement.css';
import './css/tracking-live.css';
import './css/uber-system.css';
import { QueryProvider } from '@/lib/api/QueryProvider';
import ToastContainer from '@/components/shared/ToastContainer';

const dmSans = DM_Sans({
  subsets: ['latin'],
  variable: '--font-dm-sans',
});

export const metadata: Metadata = {
  title: 'Urban Commuto - One Platform for Every Journey',
  description: 'Affordable, reliable and safe office commute with fixed routes, timings and monthly passes in Bangalore.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className={dmSans.variable}>
        <QueryProvider>
          {children}
          <ToastContainer />
        </QueryProvider>
      </body>
    </html>
  );
}
