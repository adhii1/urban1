'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CalendarDays, Check, ArrowRight, Ticket, Wallet, CreditCard } from 'lucide-react';
import { api } from '@/lib/api/client';
import { CustomerAction, CustomerChoice, CustomerSurface } from './CustomerPrimitives';

type Plan = { price: number; flexyPrices?: { trips20?: number; trips30?: number } };
type Result = { subscriptionId?: string; subscription?: { _id?: string }; order?: { orderId: string; amount: number; currency?: string } };

export default function FlexyPassFlow({ plan, walletBalance, onBack }: { plan?: Plan | null; walletBalance: number | null; onBack: () => void }) {
  const [trips, setTrips] = useState<20 | 30>(20);
  const [startDate, setStartDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [method, setMethod] = useState<'wallet' | 'razorpay'>('wallet');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [subscriptionId, setSubscriptionId] = useState('');
  const price = plan ? (trips === 20 ? plan.flexyPrices?.trips20 || plan.price : plan.flexyPrices?.trips30 || Math.round(plan.price * 1.5)) : null;

  async function buyPass() {
    if (!plan || price == null) return;
    setBusy(true); setError('');
    try {
      const response = await api.post<Result>('/book', {
        subscriptionType: 'FLEXY', tripAllowance: trips, startDate: new Date(`${startDate}T12:00:00Z`).toISOString(),
        paymentMethod: method,
      });
      if (method === 'wallet') {
        setSubscriptionId(response.data?.subscriptionId || response.data?.subscription?._id || 'active');
        return;
      }
      const order = response.data?.order;
      if (!order?.orderId || !response.data?.subscriptionId) throw new Error('Could not start payment.');
      const verify = async (paymentId: string, signature: string) => {
        await api.post('/customer/subscriptions/verify-payment', {
          subscriptionId: response.data.subscriptionId, orderId: order.orderId, paymentId, signature,
        });
        setSubscriptionId(response.data.subscriptionId || 'active');
      };
      if (process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID && window.Razorpay) {
        const checkout = new window.Razorpay({
          key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
          amount: order.amount,
          currency: order.currency || 'INR',
          name: 'Urban Commuto', description: `${trips} Flexy trips`, order_id: order.orderId,
          handler: (payment: { razorpay_payment_id: string; razorpay_signature: string }) => {
            verify(payment.razorpay_payment_id, payment.razorpay_signature).catch((reason) => setError(reason.message || 'Payment verification failed')).finally(() => setBusy(false));
          },
        });
        checkout.on('payment.failed', () => { setError('Payment failed. Please try again.'); setBusy(false); });
        checkout.open();
        return;
      }
      await verify(`pay_mock_${Date.now()}`, 'mock_signature');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not purchase the pass.');
    } finally { setBusy(false); }
  }

  return <div className="flow-page">
    <div className="flow-hero"><div><span className="flow-eyebrow">Commuto · flexible subscription</span><h1>Flexy monthly pass</h1><p>Buy a trip bundle, then request each ride at the time and place you need.</p></div><div className="flow-hero-icon"><Ticket size={36} /></div></div>
    <CustomerSurface className="flow-card uc-purchase-card">
      {subscriptionId ? <div className="flow-success"><span className="flow-success-icon"><Check size={30} /></span><h2>Your pass is active</h2><p className="flow-muted">{trips} one-way trips are ready to schedule. Each pickup to drop uses one trip; the next trip may start from any location.</p><CustomerAction asChild className="uc-purchase-next"><Link href="/customer/flexy">Schedule a Flexy ride <ArrowRight size={16} /></Link></CustomerAction></div> : <>
        <CustomerAction tone="secondary" onClick={onBack}>Back to plans</CustomerAction>
        <h2 style={{ marginTop: 20 }}>Choose your monthly trips</h2>
        <p className="flow-muted">No fixed pickup time. Request a ride at least 15 minutes before travel. One pickup to one destination uses one trip.</p>
        <div className="uc-choice-list uc-purchase-choices">{([20, 30] as const).map((count) => {
          const amount = plan ? (count === 20 ? plan.flexyPrices?.trips20 || plan.price : plan.flexyPrices?.trips30 || Math.round(plan.price * 1.5)) : null;
          return <CustomerChoice key={count} selected={trips === count} onClick={() => setTrips(count)} icon={<Ticket size={19} />} title={`${count} one-way trips`} description="Valid for 30 days · any pickup and destination" detail={amount == null ? 'Loading…' : `₹${amount.toLocaleString('en-IN')}`} />;
        })}</div>
        <label className="flow-label" htmlFor="flexy-pass-start"><CalendarDays size={15} /> Pass start date</label><input id="flexy-pass-start" className="flow-input" type="date" min={new Date().toLocaleDateString('en-CA')} value={startDate} onChange={(event) => setStartDate(event.target.value)} />
        <h3 style={{ marginTop: 20 }}>Payment</h3><div className="uc-choice-list">{process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID && <CustomerChoice selected={method === 'razorpay'} onClick={() => setMethod('razorpay')} icon={<CreditCard size={18} />} title="Pay online" description="Card, UPI or netbanking" />}<CustomerChoice selected={method === 'wallet'} onClick={() => setMethod('wallet')} icon={<Wallet size={18} />} title="Wallet" description={`Balance ₹${walletBalance ?? '—'}`} /></div>
        {error && <p className="flow-error" role="alert">{error}</p>}
        <CustomerAction className="uc-purchase-next" disabled={busy || !plan || (method === 'wallet' && walletBalance != null && price != null && walletBalance < price)} onClick={buyPass}>{busy ? 'Processing…' : `Buy ${trips}-trip pass${price ? ` · ₹${price.toLocaleString('en-IN')}` : ''}`} <ArrowRight size={16} /></CustomerAction>
      </>}
    </CustomerSurface>
  </div>;
}
