'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Bell, Headphones, MapPin, Send, Settings2, Ticket, Trash2, WalletCards } from 'lucide-react';
import { api } from '@/lib/api/client';
import { useCustomerTrip } from '@/lib/hooks/useCustomerQueries';
import { CommutePickupOtp } from './PickupOtp';
import { CustomerAction, CustomerSurface } from './CustomerPrimitives';

interface NotificationItem { _id: string; title: string; message: string; createdAt?: string; isRead?: boolean; isDeleted?: boolean; }
interface Rewards { points?: number; rewardBalance?: number; history?: unknown[]; }
interface Referral { code?: string; referralCode?: string; referrals?: unknown[]; earnings?: number; }
interface Refund { _id?: string; amount?: number; status?: string; reason?: string; createdAt?: string; bookingReference?: string; }
interface Coupon { _id: string; code: string; description?: string; discountType?: string; discountValue?: number; minOrderAmount?: number; validUntil?: string; }
interface CustomerSettings { notifications?: boolean; rideAlerts?: boolean; promoEmails?: boolean; language?: string; darkMode?: boolean; }
interface SupportTicket { _id: string; subject: string; category?: string; description?: string; status?: string; createdAt?: string; }

function FeatureHeader({ title }: { title: string }) {
  return <div className="customer-page-header"><Link href="/customer/dashboard" className="btn-back" aria-label="Back to dashboard"><ArrowLeft size={20} /></Link><h1>{title}</h1></div>;
}

interface WalletTransaction {
  id: string;
  type: string;
  description: string;
  amount: number;
  date?: string;
  status?: string;
}
interface WalletData {
  balance: number;
  currency: string;
  transactions: WalletTransaction[];
}

export function CustomerWalletPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'activity' | 'rewards' | 'refunds'>('activity');
  const [topUpAmount, setTopUpAmount] = useState(500);
  const [notice, setNotice] = useState('');
  const wallet = useQuery({ queryKey: ['wallet', 'balance'], queryFn: () => api.get<WalletData>('/wallet'), select: (response) => response.data });
  const rewards = useQuery({ queryKey: ['wallet', 'rewards'], queryFn: () => api.get<Rewards>('/wallet/rewards'), select: (response) => response.data });
  const referrals = useQuery({ queryKey: ['wallet', 'referrals'], queryFn: () => api.get<Referral>('/wallet/referrals'), select: (response) => response.data });
  const refunds = useQuery({ queryKey: ['wallet', 'refunds'], queryFn: () => api.get<Refund[]>('/wallet/refunds'), select: (response) => response.data });
  const coupons = useQuery({ queryKey: ['coupons'], queryFn: () => api.get<Coupon[]>('/coupons'), select: (response) => response.data });
  const credit = useMutation({
    mutationFn: () => api.post<{ balance: number; credited: number }>('/wallet/add', { amount: topUpAmount }),
    onSuccess: async () => {
      setNotice(`₹${topUpAmount.toLocaleString('en-IN')} added to your demo wallet.`);
      await queryClient.invalidateQueries({ queryKey: ['wallet', 'balance'] });
    },
    onError: (error) => setNotice(error instanceof Error ? error.message : 'Could not add demo credit.'),
  });
  const balance = wallet.data?.balance ?? 0;
  const isDemo = process.env.NODE_ENV === 'development';

  return <div className="customer-secondary-page wallet-page">
    <FeatureHeader title="Wallet" />
    <p className="customer-page-intro">Your ride balance and payment activity in one place.</p>
    <section className="wallet-overview" aria-label="Wallet balance">
      <div><span className="wallet-overview-label">Available balance</span><strong>₹{balance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong><small>{wallet.isLoading ? 'Checking balance…' : wallet.isError ? 'Balance unavailable. Try again.' : 'Available for eligible Shuttle and Commuto bookings'}</small></div>
      <span className="wallet-overview-icon"><WalletCards size={27} /></span>
    </section>
    {isDemo && <CustomerSurface asChild><section className="wallet-topup" aria-labelledby="wallet-topup-title">
      <div className="wallet-section-heading"><div><h2 id="wallet-topup-title">Add demo credit</h2><p>Local preview only. No payment is taken.</p></div></div>
      <div className="wallet-amounts" role="group" aria-label="Choose demo credit amount">
        {[100, 500, 1000].map((amount) => <button key={amount} type="button" className={topUpAmount === amount ? 'selected' : ''} onClick={() => { setTopUpAmount(amount); setNotice(''); }}>₹{amount.toLocaleString('en-IN')}</button>)}
      </div>
      <CustomerAction className="wallet-credit-button" onClick={() => credit.mutate()} disabled={credit.isPending || !Number.isInteger(topUpAmount) || topUpAmount < 1 || topUpAmount > 50000}>{credit.isPending ? 'Adding credit…' : `Add ₹${topUpAmount.toLocaleString('en-IN')} demo credit`}</CustomerAction>
      {notice && <p className="wallet-notice" role="status">{notice}</p>}
    </section></CustomerSurface>}
    <div className="wallet-tabs" role="tablist" aria-label="Wallet details">
      <button role="tab" aria-selected={tab === 'activity'} className={tab === 'activity' ? 'active' : ''} onClick={() => setTab('activity')}>Activity</button>
      <button role="tab" aria-selected={tab === 'rewards'} className={tab === 'rewards' ? 'active' : ''} onClick={() => setTab('rewards')}>Rewards</button>
      <button role="tab" aria-selected={tab === 'refunds'} className={tab === 'refunds' ? 'active' : ''} onClick={() => setTab('refunds')}>Refunds</button>
    </div>
    {tab === 'activity' && <CustomerSurface asChild><section role="tabpanel" className="wallet-panel"><h2>Recent activity</h2>{wallet.isLoading ? <p className="wallet-empty">Loading activity…</p> : wallet.isError ? <p className="wallet-empty">Could not load wallet activity.</p> : wallet.data?.transactions.length ? wallet.data.transactions.map((item) => <div className="wallet-transaction" key={item.id}><span className={`wallet-transaction-icon ${item.amount >= 0 ? 'credit' : 'debit'}`}><WalletCards size={17} /></span><span className="wallet-transaction-copy"><strong>{item.description}</strong><small>{item.date ? new Date(item.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Date unavailable'}</small></span><strong className={item.amount >= 0 ? 'credit' : ''}>{item.amount >= 0 ? '+' : '−'}₹{Math.abs(item.amount).toLocaleString('en-IN')}</strong></div>) : <p className="wallet-empty">No wallet activity yet.</p>}</section></CustomerSurface>}
    {tab === 'rewards' && <CustomerSurface asChild><section role="tabpanel" className="wallet-panel"><h2>Rewards</h2><div className="wallet-reward-summary"><span>Reward balance</span><strong>₹{(rewards.data?.rewardBalance ?? 0).toLocaleString('en-IN')}</strong><small>{rewards.data?.points ?? 0} points earned</small></div><div className="wallet-referral"><span>Your referral code</span><strong>{referrals.data?.code || referrals.data?.referralCode || 'Not available yet'}</strong><p>Share it with a friend. Eligible rewards appear here after their first completed ride.</p></div><h3>Available offers</h3>{coupons.isLoading ? <p className="wallet-empty">Checking offers…</p> : coupons.data?.length ? coupons.data.map((coupon) => <div key={coupon._id} className="wallet-offer"><strong>{coupon.code}</strong><span>{coupon.discountType === 'PERCENTAGE' ? `${coupon.discountValue}% off` : `₹${coupon.discountValue ?? 0} off`}</span><small>{coupon.description || 'Available on eligible journeys'}</small></div>) : <p className="wallet-empty">No offers available right now.</p>}</section></CustomerSurface>}
    {tab === 'refunds' && <CustomerSurface asChild><section role="tabpanel" className="wallet-panel"><h2>Refunds</h2>{refunds.isLoading ? <p className="wallet-empty">Checking refunds…</p> : refunds.data?.length ? refunds.data.map((refund) => <div className="wallet-transaction" key={refund._id}><span className="wallet-transaction-icon credit"><WalletCards size={17} /></span><span className="wallet-transaction-copy"><strong>{refund.reason || 'Ride adjustment'}</strong><small>{refund.status || 'Pending'} · {refund.createdAt ? new Date(refund.createdAt).toLocaleDateString('en-IN') : 'Date unavailable'}</small></span><strong>₹{refund.amount ?? 0}</strong></div>) : <p className="wallet-empty">No refunds recorded.</p>}</section></CustomerSurface>}
  </div>;
}

export function CustomerNotificationsPage() {
  const queryClient = useQueryClient();
  const notifications = useQuery({ queryKey: ['notifications'], queryFn: () => api.get<NotificationItem[]>('/notifications'), select: (response) => response.data.filter((item) => !item.isDeleted) });
  const markRead = useMutation({ mutationFn: () => api.put('/notifications/read', { ids: [] }), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }) });
  const remove = useMutation({ mutationFn: (id: string) => api.delete('/notifications/' + id), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }) });
  const unread = notifications.data?.some((item) => !item.isRead);
  return <div className="customer-secondary-page notifications-page">
    <FeatureHeader title="Notifications" />
    {unread && <div className="notifications-actions"><button type="button" onClick={() => markRead.mutate()} disabled={markRead.isPending}>Mark all as read</button></div>}
    {notifications.isLoading ? <div className="notifications-empty">Loading notifications…</div> : notifications.isError ? <div className="notifications-empty">Could not load notifications.</div> : notifications.data?.length ? <div className="notifications-list">{notifications.data.map((notification) => <article key={notification._id} className={'notification-row ' + (notification.isRead ? '' : 'unread')}><div><h2>{notification.title}</h2><p>{notification.message}</p><time>{notification.createdAt ? new Date(notification.createdAt).toLocaleString('en-IN') : ''}</time></div><button type="button" aria-label="Delete notification" onClick={() => remove.mutate(notification._id)} disabled={remove.isPending}><Trash2 size={18} /></button></article>)}</div> : <div className="notifications-empty"><span className="notifications-empty-icon"><Bell size={24} /></span><h2>You&apos;re all caught up</h2><p>Ride updates and account notices will appear here.</p></div>}
  </div>;
}

export function CustomerSettingsPage() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: ['customer', 'settings'], queryFn: () => api.get<CustomerSettings>('/customer/settings'), select: (response) => response.data });
  const update = useMutation({ mutationFn: (payload: CustomerSettings) => api.put<CustomerSettings>('/customer/settings', payload), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['customer', 'settings'] }) });
  const change = (key: 'notifications' | 'rideAlerts' | 'promoEmails', value: boolean) => update.mutate({ ...(settings.data || {}), [key]: value });
  const rows: Array<{ key: 'notifications' | 'rideAlerts' | 'promoEmails'; title: string; description: string }> = [{ key: 'notifications', title: 'Push notifications', description: 'Important account and commute updates.' }, { key: 'rideAlerts', title: 'Ride alerts', description: 'Pickup, driver and route updates.' }, { key: 'promoEmails', title: 'Offers and promotions', description: 'Relevant pass and wallet offers.' }];
  return <><FeatureHeader title="Settings" /><main className="dashboard-main container" style={{ paddingTop: 18 }}><section className="glass-card" style={{ padding: 18 }}><h2 className="section-heading"><Settings2 size={16} style={{ verticalAlign: -3, marginRight: 6 }} /> Preferences</h2>{settings.isLoading ? <p style={{ color: '#64748B' }}>Loading preferences…</p> : rows.map((row) => <label key={row.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '14px 0', borderBottom: '1px solid #F1F5F9' }}><span><strong style={{ display: 'block', fontSize: 13 }}>{row.title}</strong><span style={{ color: '#64748B', fontSize: 11 }}>{row.description}</span></span><input type="checkbox" checked={Boolean(settings.data?.[row.key])} onChange={(event) => change(row.key, event.target.checked)} disabled={update.isPending} /></label>)}</section><Link href="/customer/profile" className="glass-card" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 16, marginTop: 16 }}><MapPin size={18} color="#16C15D" /><span><strong style={{ display: 'block', fontSize: 13 }}>Saved locations</strong><span style={{ color: '#64748B', fontSize: 11 }}>Manage your home and office stops.</span></span></Link></main></>;
}

export function CustomerSupportPage() {
  const queryClient = useQueryClient();
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const tickets = useQuery({ queryKey: ['support'], queryFn: () => api.get<SupportTicket[]>('/support'), select: (response) => response.data });
  const submit = useMutation({ mutationFn: () => api.post<SupportTicket>('/support', { subject, category: 'OTHER', description }), onSuccess: () => { setSubject(''); setDescription(''); queryClient.invalidateQueries({ queryKey: ['support'] }); } });
  return <><FeatureHeader title="Help & Support" /><main className="dashboard-main container" style={{ paddingTop: 18 }}><section className="glass-card" style={{ padding: 18 }}><h2 className="section-heading"><Headphones size={17} style={{ verticalAlign: -3, marginRight: 6 }} /> How can we help?</h2><form onSubmit={(event) => { event.preventDefault(); submit.mutate(); }}><label style={{ display: 'block', fontSize: 12, fontWeight: 600 }}>Subject<input required value={subject} onChange={(event) => setSubject(event.target.value)} style={{ width: '100%', marginTop: 6, padding: 12, border: '1px solid #E2E8F0', borderRadius: 10 }} placeholder="Booking, payment, or safety issue" /></label><label style={{ display: 'block', marginTop: 14, fontSize: 12, fontWeight: 600 }}>Describe the issue<textarea required value={description} onChange={(event) => setDescription(event.target.value)} rows={5} style={{ width: '100%', marginTop: 6, padding: 12, border: '1px solid #E2E8F0', borderRadius: 10 }} placeholder="Tell us what happened…" /></label><button className="btn-primary" style={{ marginTop: 14, width: '100%', justifyContent: 'center' }} disabled={submit.isPending}><Send size={16} /> {submit.isPending ? 'Sending…' : 'Send support request'}</button></form></section><section style={{ marginTop: 20 }}><h2 className="section-heading"><Ticket size={16} style={{ verticalAlign: -3, marginRight: 6 }} /> Recent requests</h2>{tickets.isLoading ? <p style={{ color: '#64748B' }}>Loading support requests…</p> : tickets.data?.length ? tickets.data.map((ticket) => <div key={ticket._id} className="glass-card" style={{ padding: 14, marginBottom: 10 }}><strong style={{ fontSize: 13 }}>{ticket.subject}</strong><p style={{ color: '#64748B', fontSize: 11 }}>{ticket.status || 'OPEN'} · {ticket.createdAt ? new Date(ticket.createdAt).toLocaleDateString('en-IN') : ''}</p></div>) : <p style={{ color: '#64748B' }}>No support requests yet.</p>}</section></main></>;
}

export function CustomerRideDetailsPage({ rideId }: { rideId: string }) {
  const { data: trip, isLoading, isError } = useCustomerTrip(rideId);
  const route = trip?.routeId;
  const pickup = trip?.myEntry?.pickupStop?.stopName || trip?.myEntry?.pickupLocation?.address || trip?.pickupLocation?.address || route?.startLocation || 'Pickup details pending';
  const drop = trip?.myEntry?.dropStop?.stopName || trip?.myEntry?.dropLocation?.address || trip?.dropLocation?.address || route?.endLocation || 'Drop details pending';
  return <div className="customer-secondary-page ride-details-page">
    <FeatureHeader title="Ride details" />
    {isLoading ? <div className="ride-details-state">Loading ride details…</div> : isError || !trip ? <div className="ride-details-state">Could not load this ride.</div> : <>
      <section className="ride-details-card" aria-label="Journey details">
        <div className="ride-details-top"><span className="ride-details-status">{trip.status.replaceAll('_', ' ')}</span><span>{trip.tripDate ? new Date(trip.tripDate).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Scheduled'}</span></div>
        <h2>{route?.name || 'Your ride'}</h2>
        <div className="ride-details-route"><div><span className="ride-details-dot pickup" /><span><small>Pickup</small><strong>{pickup}</strong></span></div><div><span className="ride-details-dot drop" /><span><small>Drop</small><strong>{drop}</strong></span></div></div>
      </section>
      <CommutePickupOtp trip={trip} />
      <section className="ride-details-card"><h2>Driver & vehicle</h2><p>{trip.driverId?.name || 'Driver details will appear before pickup'}{trip.driverId?.vehicleNumber ? ' · ' + trip.driverId.vehicleNumber : ''}</p></section>
    </>}
  </div>;
}
