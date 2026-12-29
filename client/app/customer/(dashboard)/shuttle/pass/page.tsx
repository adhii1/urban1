'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BusFront, Check, ArrowRight, Wallet, CreditCard } from 'lucide-react';
import { api } from '@/lib/api/client';

type Plan = { tier: string; price: number };
type Booking = { subscriptionId?: string; order?: { orderId: string; amount: number; currency?: string } };

export default function ShuttlePassPage() {
  const [price, setPrice] = useState<number | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [method, setMethod] = useState<'wallet' | 'razorpay'>('wallet');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    api.get<Plan[]>('/customer/plans').then((res) => setPrice((res.data || []).find((plan) => plan.tier === 'Standard')?.price ?? null)).catch(() => setError('Could not load shuttle pass pricing.'));
    api.get<{ balance: number }>('/wallet').then((res) => setBalance(res.data?.balance ?? 0)).catch(() => {});
  }, []);

  async function purchase() {
    setBusy(true); setError('');
    try {
      const result = await api.post<Booking>('/book', {
        subscriptionType: 'SHUTTLE', startDate: new Date(`${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}T12:00:00Z`).toISOString(), paymentMethod: method,
      });
      if (method === 'wallet') { setComplete(true); return; }
      const order = result.data?.order;
      if (!order?.orderId || !result.data?.subscriptionId) throw new Error('Could not start payment.');
      const verify = async (paymentId: string, signature: string) => {
        await api.post('/customer/subscriptions/verify-payment', {
          subscriptionId: result.data.subscriptionId, orderId: order.orderId, paymentId, signature,
        });
        setComplete(true);
      };
      if (process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID && window.Razorpay) {
        const checkout = new window.Razorpay({
          key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID, amount: order.amount, currency: order.currency || 'INR',
          name: 'Urban Commuto', description: '30-day shuttle pass', order_id: order.orderId,
          handler: (payment: { razorpay_payment_id: string; razorpay_signature: string }) => {
            verify(payment.razorpay_payment_id, payment.razorpay_signature).catch((reason) => setError(reason.message || 'Payment verification failed')).finally(() => setBusy(false));
          },
        });
        checkout.on('payment.failed', () => { setError('Payment failed. Please try again.'); setBusy(false); });
        checkout.open(); return;
      }
      await verify(`pay_mock_${Date.now()}`, 'mock_signature');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not buy shuttle pass.'); }
    finally { setBusy(false); }
  }

  return <div className="flow-page"><div className="flow-hero"><div><span className="flow-eyebrow">Shuttle · monthly travel</span><h1>Shuttle pass</h1><p>Travel on active routes for 30 days. Reserve a seat for each bus and show its QR ticket when boarding.</p></div><div className="flow-hero-icon"><BusFront size={34} /></div></div><div className="flow-card" style={{ maxWidth: 620, margin: '20px auto' }}>{complete ? <div className="flow-success"><span className="flow-success-icon"><Check size={30} /></span><h2>Pass active</h2><p className="flow-muted">You can now book seats without paying for each shuttle ride.</p><Link className="flow-primary" href="/customer/shuttle" style={{ display: 'inline-flex', marginTop: 20 }}>Book a shuttle seat <ArrowRight size={16} /></Link></div> : <><h2>30-day unlimited shuttle pass</h2><p className="flow-muted">Covers one passenger on scheduled shuttle routes. A seat reservation and boarding QR are still required for every trip.</p><div className="flow-total" style={{ marginTop: 20 }}><span>Monthly price</span><strong>{price == null ? 'Loading…' : `₹${price.toLocaleString('en-IN')}`}</strong></div><h3 style={{ marginTop: 24 }}>Payment</h3><div className="flow-options">{process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID && <button type="button" className={`flow-option ${method === 'razorpay' ? 'selected' : ''}`} onClick={() => setMethod('razorpay')}><span className="flow-option-icon"><CreditCard size={18} /></span><span><strong>Pay online</strong><small>Card, UPI or netbanking</small></span></button>}<button type="button" className={`flow-option ${method === 'wallet' ? 'selected' : ''}`} onClick={() => setMethod('wallet')}><span className="flow-option-icon"><Wallet size={18} /></span><span><strong>Wallet</strong><small>Balance ₹{balance ?? '—'}</small></span></button></div>{error && <p className="flow-error" role="alert">{error}</p>}<button className="flow-primary" type="button" disabled={busy || price == null || (method === 'wallet' && balance != null && balance < price)} onClick={purchase} style={{ width: '100%', justifyContent: 'center', marginTop: 20 }}>{busy ? 'Processing…' : `Buy shuttle pass${price ? ` · ₹${price.toLocaleString('en-IN')}` : ''}`} <ArrowRight size={16} /></button></>}</div></div>;
}
