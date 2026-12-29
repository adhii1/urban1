'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import { MapPin, Calendar, Check, Loader, ArrowRight, ArrowLeft, Bus, Briefcase, Users, Wallet, CreditCard, Navigation } from 'lucide-react';
import { api } from '@/lib/api/client';
import { useToast } from '@/stores/toastStore';
import Link from 'next/link';
import LocationSelector from '../profile/LocationSelector';
import { useRideBooking } from '@/lib/hooks/useRideBooking';
import FlexyPassFlow from '@/components/customer/FlexyPassFlow';
import CommutoCalendar from '@/components/customer/CommutoCalendar';
import { CustomerAction, CustomerChoice } from '@/components/customer/CustomerPrimitives';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { on: (event: string, callback: () => void) => void; open: () => void };
  }
}

type PlanItem = { tier: string; price: number; durationDays?: number; flexyPrices?: { trips20?: number; trips30?: number } };
type Assignment = { driver: { name: string; vehicleNumber?: string; vehicleModel?: string; vehicleCapacity?: number }; area?: string; distanceKm?: number };
type BookingData = { subscription?: { _id?: string; subscriptionId?: string }; assignment?: Assignment | null; reason?: string | null; tripsGenerated?: string[]; subscriptionId?: string; order?: { orderId: string; amount: number; currency?: string } };
type ActiveBooking = { _id?: string; assignedDriverId?: Assignment['driver']; assignedAreaId?: { name?: string } };

const DAYS = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
];

function defaultFlexyDate() {
  const date = new Date();
  if (date.getHours() > 7 || (date.getHours() === 7 && date.getMinutes() >= 55)) date.setDate(date.getDate() + 1);
  return date.toLocaleDateString('en-CA');
}

function defaultCommutoStartDate() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  while (date.getDay() === 0 || date.getDay() === 6) date.setDate(date.getDate() + 1);
  return date.toLocaleDateString('en-CA');
}

type BookingModel = 'HYBRID' | 'WEEKDAYS' | 'FLEXY' | 'SHUTTLE';
type BookingStep = 'model' | 'location' | 'availability' | 'duration' | 'start' | 'confirm' | 'payment' | 'result';

const MODEL_INFO: Record<BookingModel, { title: string; subtitle: string; icon: typeof Briefcase; color: string; description: string }> = {
  WEEKDAYS: {
    title: 'Fixed Plan',
    subtitle: 'Mon–Fri daily commute',
    icon: Briefcase,
    color: '#16C15D',
    description: 'Full weekday commute Monday through Friday. Shared ride, auto-assigned driver. Best value for daily office commute.',
  },
  HYBRID: {
    title: 'Hybrid Plan',
    subtitle: 'Pick any 3 days per week',
    icon: Calendar,
    color: '#3B82F6',
    description: 'Choose your commute days (e.g. Mon, Wed, Fri). Shared ride with other passengers in your area. Auto-assigned driver.',
  },
  FLEXY: {
    title: 'Flexy Plan',
    subtitle: 'Book on the days you need',
    icon: Navigation,
    color: '#A66B19',
    description: 'Prepaid monthly pass with 20 or 30 one-way trips. Schedule each ride when you need it.',
  },
  SHUTTLE: {
    title: 'Shuttle',
    subtitle: 'Fixed route, bus-stop style',
    icon: Bus,
    color: '#8B5CF6',
    description: 'Fixed route with managed pickup/drop stops. Multiple passengers board at designated stops. Most affordable option.',
  },
};

export default function SubscribePage() {
  const { showToast } = useToast();
  const { activeRide, isConnected, requestRide } = useRideBooking();
  const [step, setStep] = useState<BookingStep>('model');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ data: BookingData } | null>(null);
  const [flexySubmitted, setFlexySubmitted] = useState(false);
  const [flexyRideId, setFlexyRideId] = useState<string | null>(null);
  const [previousRideId, setPreviousRideId] = useState<string | null>(null);
  const [flexyPayment, setFlexyPayment] = useState<'ON_RIDE' | 'ONLINE_AFTER_RIDE'>('ON_RIDE');

  // Form state
  const [model, setModel] = useState<BookingModel | ''>('');
  // Location as { address, coordinates: [lng, lat] }
  const [pickup, setPickup] = useState<{ address: string; coordinates: [number, number] } | null>(null);
  const [drop, setDrop] = useState<{ address: string; coordinates: [number, number] } | null>(null);
  const [selectedDays, setSelectedDays] = useState<number[]>([]);
  const [pickupTime, setPickupTime] = useState('08:00');
  const [returnPickupTime, setReturnPickupTime] = useState('18:00');
  const [startDate, setStartDate] = useState(defaultCommutoStartDate);
  const [durationDays, setDurationDays] = useState<15 | 30 | 90>(30);
  // Which location the picker modal is editing ('pickup' | 'drop' | null)
  const [locationPicker, setLocationPicker] = useState<'pickup' | 'drop' | null>(null);

  // Payment
  const [paymentMethod, setPaymentMethod] = useState<'wallet' | 'razorpay'>('wallet');
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [plans, setPlans] = useState<PlanItem[]>([]);

  // Load plan catalog (for real prices), wallet balance, and Razorpay checkout.
  useEffect(() => {
    api.get<PlanItem[]>('/customer/plans').then((r) => setPlans(r.data || [])).catch(() => {});
    api.get<{ balance: number }>('/wallet').then((r) => setWalletBalance(r.data?.balance ?? 0)).catch(() => {});
    api.get<{ homeLocation?: { address?: string; coordinates?: number[] }; pickupLocation?: { address?: string; coordinates?: number[] }; dropLocation?: { address?: string; coordinates?: number[] } }>('/customer/profile').then((res) => {
      const home = res.data.homeLocation?.address ? res.data.homeLocation : res.data.pickupLocation;
      const office = res.data.dropLocation;
      if (home?.address && home.coordinates?.length === 2 && home.coordinates.some((n) => n !== 0)) setPickup((previous) => previous || { address: home.address!, coordinates: home.coordinates as [number, number] });
      if (office?.address && office.coordinates?.length === 2 && office.coordinates.some((n) => n !== 0)) setDrop((previous) => previous || { address: office.address!, coordinates: office.coordinates as [number, number] });
    }).catch(() => {});
    if (!document.getElementById('razorpay-script')) {
      const script = document.createElement('script');
      script.id = 'razorpay-script';
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      document.body.appendChild(script);
    }
  }, []);

  // Deep links from the three dashboard service sections keep their existing flows.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedModel = params.get('model');
    const timer = window.setTimeout(() => {
      if (requestedModel === 'SHUTTLE' || requestedModel === 'WEEKDAYS' || requestedModel === 'HYBRID' || requestedModel === 'FLEXY') {
        setModel(requestedModel);
        setSelectedDays(requestedModel === 'HYBRID' || requestedModel === 'FLEXY' ? [] : [1, 2, 3, 4, 5]);
        if (requestedModel === 'FLEXY') setStartDate(defaultFlexyDate());
        setStep('location');
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // subscriptionType -> Plan.tier, to look up the live price from the catalog.
  const TIER_FOR_MODEL: Record<BookingModel, string> = { WEEKDAYS: 'Weekday', HYBRID: 'Hybrid', FLEXY: 'Flexy', SHUTTLE: 'Standard' };
  const planForModel = model ? plans.find((p) => p.tier === TIER_FOR_MODEL[model]) : null;
  const planPrice: number | null = planForModel?.price ?? null;
  const checkoutPrice = planPrice == null ? null : Math.round(planPrice * durationDays / (planForModel?.durationDays || 30));
  const FLOW_STEPS: BookingStep[] = ['model', 'location', 'availability', 'duration', 'start', 'confirm', 'payment', 'result'];
  const FLOW_LABELS = ['Plan', 'Locations', 'Availability', 'Duration', 'Schedule', 'Review', 'Payment', 'Confirmation'];

  const toggleDay = (day: number) => {
    if (model === 'HYBRID' && (day === 0 || day === 6)) {
      showToast('Hybrid plans run on weekdays only', 'error');
      return;
    }
    if (model === 'HYBRID' && !selectedDays.includes(day) && selectedDays.length >= 3) {
      showToast('Hybrid plan allows max 3 days per week', 'error');
      return;
    }
    setSelectedDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const selectModel = (m: BookingModel) => {
    setModel(m);
    if (m === 'FLEXY') setStartDate(defaultFlexyDate());
    if (m === 'WEEKDAYS') setSelectedDays([1, 2, 3, 4, 5]);
    else if (m === 'SHUTTLE') setSelectedDays([1, 2, 3, 4, 5]);
    else setSelectedDays([]);
    setStep('location');
  };

  const handleLocationSelect = (loc: { address: string; coordinates: [number, number] }) => {
    if (locationPicker === 'pickup') setPickup(loc);
    else if (locationPicker === 'drop') setDrop(loc);
    setLocationPicker(null);
  };

  const buildBody = (method: 'wallet' | 'razorpay') => ({
    subscriptionType: model,
    pickupLocation: {
      address: pickup?.address || '',
      coordinates: pickup?.coordinates || [0, 0],
    },
    dropLocation: {
      address: drop?.address || '',
      coordinates: drop?.coordinates || [0, 0],
    },
    scheduleDays: selectedDays,
    pickupTime: model === 'FLEXY' ? 'Flexible' : pickupTime,
    startDate: new Date(`${startDate}T00:00:00`).toISOString(),
    durationDays,
    returnPickupTime,
    preferences: {},
    paymentMethod: method,
  });

  const finish = (response: { data: BookingData }) => {
    setResult(response);
    setStep('result');
    showToast('Subscription active!', 'success');
  };

  useEffect(() => {
    if (flexySubmitted && activeRide?._id && activeRide._id !== previousRideId) {
      const timer = window.setTimeout(() => { setFlexyRideId(activeRide._id); setFlexySubmitted(false); setLoading(false); setStep('result'); }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [flexySubmitted, activeRide?._id, previousRideId]);

  useEffect(() => {
    if (!flexySubmitted) return;
    const timer = window.setTimeout(() => { setFlexySubmitted(false); setLoading(false); showToast('The ride request did not complete. Please try again.', 'error'); }, 20000);
    return () => window.clearTimeout(timer);
  }, [flexySubmitted, showToast]);

  const handleSubmit = async () => {
    if (!model) { showToast('Select a booking model', 'error'); return; }
    if (!pickup || !drop) { showToast('Set pickup and drop locations', 'error'); return; }
    if (model === 'HYBRID' && selectedDays.length !== 3) { showToast('Select exactly 3 weekdays for the Hybrid plan', 'error'); return; }

    if (model === 'FLEXY') {
      if (!isConnected) { showToast('Connecting to ride booking. Please try again in a moment.', 'error'); return; }
      if (activeRide && !['COMPLETED', 'CANCELLED', 'NO_DRIVER'].includes(activeRide.status)) { showToast('You already have an active ride. Manage it in Cab Service.', 'error'); return; }
      const requestedAt = new Date(`${startDate}T${pickupTime}:00`);
      if (Number.isNaN(requestedAt.getTime())) { showToast('Choose a valid pickup date and time', 'error'); return; }
      if (requestedAt.getTime() <= Date.now() + 5 * 60 * 1000) { showToast('Choose a pickup time at least five minutes from now', 'error'); return; }
      setLoading(true);
      setPreviousRideId(activeRide?._id || null);
      setFlexySubmitted(true);
      requestRide(pickup, drop, undefined, {
        pickupIntent: 'SCHEDULED',
        scheduledPickupAt: requestedAt.toISOString(),
        preferences: { extraLuggage: false, childSeat: false, womenDriver: false, driverLanguage: '', note: '', paymentIntent: flexyPayment },
      });
      return;
    }

    setLoading(true);
    try {
      if (paymentMethod === 'wallet') {
        const response = await api.post<BookingData>('/book', buildBody('wallet'));
        finish(response);
      } else {
        // Razorpay: create the order, complete checkout, then verify.
        const orderRes = await api.post<BookingData>('/book', buildBody('razorpay'));
        const data = orderRes.data;
        if (!data.order?.orderId) throw new Error('The payment order could not be created.');
        const verifyAndFinish = async (payment: { orderId: string; paymentId: string; signature: string }) => {
          await api.post('/customer/subscriptions/verify-payment', {
            subscriptionId: data.subscriptionId,
            orderId: payment.orderId,
            paymentId: payment.paymentId,
            signature: payment.signature,
          });
          // Re-read the activated subscription (with driver assignment) for the result screen.
          const booking = await api.get<ActiveBooking>('/booking');
          finish({ data: { subscription: booking.data, assignment: booking.data?.assignedDriverId ? { driver: booking.data.assignedDriverId, area: booking.data.assignedAreaId?.name } : null } });
        };

        const RazorpayCheckout = window.Razorpay;
        if (process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID && RazorpayCheckout && data.order?.orderId) {
          const rzp = new RazorpayCheckout({
            key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || '',
            amount: data.order.amount,
            currency: data.order.currency || 'INR',
            name: 'TORQQ',
            description: `${model} subscription`,
            order_id: data.order.orderId,
            handler: (resp: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
              verifyAndFinish({ orderId: resp.razorpay_order_id, paymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature })
                .catch((e) => showToast(e.message || 'Payment verification failed', 'error'))
                .finally(() => setLoading(false));
            },
            theme: { color: '#16C15D' },
          });
          rzp.on('payment.failed', () => { showToast('Payment failed. Please try again.', 'error'); setLoading(false); });
          rzp.open();
          return; // handler/finally manages loading
        }

        // Mock mode (no Razorpay script / dev): verify with mock identifiers.
        await verifyAndFinish({ orderId: data.order.orderId, paymentId: `pay_mock_${Date.now()}`, signature: 'mock_signature' });
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Booking failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  const modelInfo = model ? MODEL_INFO[model] : null;

  if (String(model) === 'FLEXY') return <FlexyPassFlow plan={planForModel} walletBalance={walletBalance} onBack={() => { setModel(''); setStep('model'); }} />;

  return (
    <div className="flow-page">
      <div className="flow-hero"><div><span className="flow-eyebrow">Home · Office · Home</span><h1>Plan your Commuto</h1><p>Choose a weekday, hybrid, or flexible ride and review every detail before booking.</p></div><div className="flow-hero-visual"><Image src="/mobility-commuto.jpg" alt="Commuters approaching a shared office ride" fill sizes="220px" /></div></div>
      <div className="commuto-progress" aria-label="Commuto booking progress"><div><span>Step {FLOW_STEPS.indexOf(step) + 1} of {FLOW_STEPS.length}</span><strong>{FLOW_LABELS[FLOW_STEPS.indexOf(step)]}</strong></div><div className="commuto-progress-track"><span style={{ width: `${((FLOW_STEPS.indexOf(step) + 1) / FLOW_STEPS.length) * 100}%` }} /></div></div>
      <div style={{ maxWidth: step === 'start' ? '1080px' : '620px', margin: '14px auto' }} className="flow-card">

      {/* Step 1: Choose Model */}
      {step === 'model' && (
        <div>
          <h2>Choose your plan</h2>
          <p className="flow-muted">Select the commute that fits your week.</p>
          <div className="uc-choice-list">
            {(['WEEKDAYS', 'HYBRID', 'FLEXY'] as BookingModel[]).map((key) => {
              const info = MODEL_INFO[key];
              const Icon = info.icon;
              const livePrice = plans.find((entry) => entry.tier === TIER_FOR_MODEL[key])?.price;
              return (
                <CustomerChoice
                  key={key}
                  onClick={() => selectModel(key)}
                  selected={model === key}
                  icon={<Icon size={20} />}
                  title={info.title}
                  description={info.subtitle}
                  detail={key === 'FLEXY' ? '20 or 30 trips / month' : livePrice != null ? `₹${livePrice.toLocaleString('en-IN')} / plan` : 'Price at checkout'}
                />
              );
            })}

          </div>
        </div>
      )}

      {/* Step 2: Location with Map */}
      {step === 'location' && modelInfo && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
            <span style={{ width: '28px', height: '28px', borderRadius: '8px', background: `${modelInfo.color}15`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <modelInfo.icon size={14} color={modelInfo.color} />
            </span>
            <h3 style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>{modelInfo.title} — Set Locations</h3>
          </div>

          <p style={{ fontSize: '11px', color: '#64748B', marginBottom: '16px' }}>
            Search for a place, drop a pin on the map, or use your current location.
          </p>

          {/* Pickup picker */}
          <CustomerAction
            tone="secondary"
            className="uc-location"
            onClick={() => setLocationPicker('pickup')}
          >
            <span className="uc-choice__icon"><MapPin size={18} /></span>
            <span className="uc-choice__body"><small>Home pickup</small><strong>{pickup?.address || 'Set pickup location'}</strong></span>
          </CustomerAction>

          {/* Drop picker */}
          <CustomerAction
            tone="secondary"
            className="uc-location"
            onClick={() => setLocationPicker('drop')}
          >
            <span className="uc-choice__icon"><MapPin size={18} /></span>
            <span className="uc-choice__body"><small>Office drop</small><strong>{drop?.address || 'Set drop location'}</strong></span>
          </CustomerAction>

          <CustomerAction
            onClick={() => { if (!pickup || !drop) { showToast('Set both pickup and drop', 'error'); return; } setStep('availability'); }}
            className="uc-location-continue"
            disabled={!pickup || !drop}
          >
            Continue <ArrowRight size={16} />
          </CustomerAction>
          <CustomerAction tone="quiet" className="uc-location-back" onClick={() => { setStep('model'); setModel(''); }}><ArrowLeft size={14} /> Back to plans</CustomerAction>
        </div>
      )}

      {step === 'availability' && modelInfo && <div><h2>Check your commute</h2><p className="flow-muted">Your home and office locations are ready. Driver matching and pickup availability are finalized after the booking is placed.</p><div className="flow-summary-row"><span>Home pickup</span><strong>{pickup?.address}</strong></div><div className="flow-summary-row"><span>Office drop</span><strong>{drop?.address}</strong></div><div className="flow-summary-row"><span>Plan</span><strong>{modelInfo.title}</strong></div><div className="flow-status" style={{ marginTop: 18 }}>{model === 'FLEXY' ? 'Your route is ready. You will pay for this ride after the trip.' : 'The plan is available in the current catalog. Driver assignment is checked after payment.'}</div><div className="flow-actions"><button className="flow-secondary" onClick={() => setStep('location')}>Back</button><button className="flow-primary" disabled={model !== 'FLEXY' && !planForModel} onClick={() => setStep('duration')}>{model === 'FLEXY' ? 'Continue' : 'Choose duration'} <ArrowRight size={16} /></button></div>{model !== 'FLEXY' && !planForModel && <p className="flow-error">This plan is not currently available.</p>}</div>}

      {step === 'duration' && modelInfo && <div><h2>{model === 'FLEXY' ? 'Your ride' : 'Choose your duration'}</h2><p className="flow-muted">{model === 'FLEXY' ? 'Flexy is pay per ride. There is no pass or upfront subscription charge.' : 'The total is calculated from the current plan catalog price.'}</p><div className="flow-options">{model === 'FLEXY' ? <div className="flow-option selected"><span className="flow-option-icon"><Navigation size={18} /></span><span><strong>One ride</strong><small>Pay after the trip</small></span></div> : ([15, 30, 90] as const).map((days) => <button key={days} className={`flow-option ${durationDays === days ? 'selected' : ''}`} onClick={() => setDurationDays(days)}><span className="flow-option-icon"><Calendar size={18} /></span><span><strong>{days === 30 ? '1 Month' : days === 90 ? '3 Months' : '15 Days'}</strong><small>{planPrice == null ? 'Price at checkout' : `₹${Math.round(planPrice * days / (planForModel?.durationDays || 30)).toLocaleString('en-IN')} total`}</small></span></button>)}</div><div className="flow-actions"><button className="flow-secondary" onClick={() => setStep('availability')}>Back</button><button className="flow-primary" onClick={() => setStep('start')}>{model === 'FLEXY' ? 'Choose travel date' : 'Choose start date'} <ArrowRight size={16} /></button></div></div>}

      {step === 'start' && <div><h2>Select date and time</h2><p className="flow-muted">Set the start date, pickup and return times, and weekly travel pattern for your pass.</p><CommutoCalendar startDate={startDate} onStartDate={setStartDate} pickupTime={pickupTime} onPickupTime={setPickupTime} returnTime={returnPickupTime} onReturnTime={setReturnPickupTime} hybrid={model === 'HYBRID'} selectedDays={selectedDays} onToggleDay={toggleDay} /><div className="flow-actions"><button className="flow-secondary" onClick={() => setStep('duration')}>Back</button><button className="flow-primary" disabled={!startDate || [0, 6].includes(new Date(`${startDate}T12:00:00`).getDay()) || pickupTime >= returnPickupTime || (model === 'HYBRID' && selectedDays.length !== 3)} onClick={() => setStep('confirm')}>Review schedule <ArrowRight size={16} /></button></div></div>}

      {step === 'confirm' && modelInfo && (
        <div>
          <h3 style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A', marginBottom: '16px' }}>Confirm Your Booking</h3>

          <div className="glass-card" style={{ padding: '18px', marginBottom: '16px' }}>
            {/* Plan summary */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', paddingBottom: '12px', borderBottom: '1px solid #F1F5F9' }}>
              <span style={{ width: '32px', height: '32px', borderRadius: '8px', background: `${modelInfo.color}15`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <modelInfo.icon size={16} color={modelInfo.color} />
              </span>
              <div>
                <strong style={{ fontSize: '14px', color: '#0F172A' }}>{modelInfo.title}</strong>
                <p style={{ fontSize: '11px', color: '#64748B' }}>{model === 'FLEXY' ? 'One ride · pay after trip' : checkoutPrice != null ? `₹${checkoutPrice.toLocaleString('en-IN')} for ${durationDays} days` : 'Price confirmed at checkout'}</p>
              </div>
            </div>

            {/* Details */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748B', fontWeight: 600 }}>Schedule</span>
                <span style={{ color: '#0F172A', fontWeight: 700 }}>
                  {model === 'FLEXY' ? startDate : selectedDays.map((d) => DAYS[d].label).join(', ')}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748B', fontWeight: 600 }}>Pickup Time</span>
                <span style={{ color: '#0F172A', fontWeight: 700 }}>{pickupTime}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: '#64748B', fontWeight: 600 }}>{model === 'FLEXY' ? 'Travel date' : 'Start · duration'}</span><span style={{ color: '#0F172A', fontWeight: 700 }}>{startDate}{model === 'FLEXY' ? '' : ` · ${durationDays} days`}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748B', fontWeight: 600 }}>Ride Type</span>
                <span style={{ color: '#0F172A', fontWeight: 700 }}>{model === 'FLEXY' ? 'Single ride' : 'Shared (pooled)'}</span>
              </div>
            </div>

            {/* Locations */}
            <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid #F1F5F9' }}>
              <div style={{ marginBottom: '8px' }}>
                <span style={{ fontSize: '9px', fontWeight: 700, color: '#16C15D', textTransform: 'uppercase' }}>Pickup</span>
                <p style={{ fontSize: '12px', color: '#0F172A', marginTop: '2px' }}>{pickup?.address || 'Not set'}</p>
              </div>
              <div>
                <span style={{ fontSize: '9px', fontWeight: 700, color: '#3B82F6', textTransform: 'uppercase' }}>Drop</span>
                <p style={{ fontSize: '12px', color: '#0F172A', marginTop: '2px' }}>{drop?.address || 'Not set'}</p>
              </div>
            </div>
          </div>

          <div className="flow-actions"><button className="flow-secondary" onClick={() => setStep('start')}>Back</button><button className="flow-primary" onClick={() => setStep('payment')}>Continue to payment <ArrowRight size={16} /></button></div>
        </div>
      )}

      {step === 'payment' && modelInfo && <div><h2>Payment method</h2><p className="flow-muted">{model === 'FLEXY' ? 'No charge now. The final fare is collected after your ride.' : 'Choose how you would like to pay.'}</p>
          {model === 'FLEXY' ? <div className="flow-options"><button type="button" className={`flow-option ${flexyPayment === 'ON_RIDE' ? 'selected' : ''}`} onClick={() => setFlexyPayment('ON_RIDE')}><span className="flow-option-icon"><Wallet size={18} /></span><span><strong>Pay on ride</strong><small>Settle after the trip</small></span></button><button type="button" className={`flow-option ${flexyPayment === 'ONLINE_AFTER_RIDE' ? 'selected' : ''}`} onClick={() => setFlexyPayment('ONLINE_AFTER_RIDE')}><span className="flow-option-icon"><CreditCard size={18} /></span><span><strong>Pay online later</strong><small>Pay when the final fare is known</small></span></button></div> : <>
          {/* Payment method */}
          <div className="glass-card" style={{ padding: '16px', marginBottom: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <strong style={{ fontSize: '13px', color: '#0F172A' }}>Payment</strong>
              {checkoutPrice != null && <span style={{ fontSize: '15px', fontWeight: 800, color: '#0F172A' }}>₹{checkoutPrice}</span>}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button onClick={() => setPaymentMethod('wallet')} style={{ flex: 1, padding: '12px', borderRadius: '10px', border: paymentMethod === 'wallet' ? '2px solid #16C15D' : '1px solid #E2E8F0', background: paymentMethod === 'wallet' ? '#F0FDF4' : '#fff', cursor: 'pointer', textAlign: 'left' }}>
                <Wallet size={14} color="#16C15D" style={{ display: 'inline', marginRight: '6px' }} />
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#0F172A' }}>Wallet</span>
                <p style={{ fontSize: '11px', color: walletBalance != null && checkoutPrice != null && walletBalance < checkoutPrice ? '#DC2626' : '#64748B', marginTop: '4px' }}>
                  Balance: ₹{walletBalance ?? '—'}
                </p>
              </button>
              {process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID && <button onClick={() => setPaymentMethod('razorpay')} style={{ flex: 1, padding: '12px', borderRadius: '10px', border: paymentMethod === 'razorpay' ? '2px solid #3B82F6' : '1px solid #E2E8F0', background: paymentMethod === 'razorpay' ? '#EFF6FF' : '#fff', cursor: 'pointer', textAlign: 'left' }}>
                <CreditCard size={14} color="#3B82F6" style={{ display: 'inline', marginRight: '6px' }} />
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#0F172A' }}>Pay online</span>
                <p style={{ fontSize: '11px', color: '#64748B', marginTop: '4px' }}>Card / UPI / netbanking</p>
              </button>}
            </div>
            {paymentMethod === 'wallet' && walletBalance != null && checkoutPrice != null && walletBalance < checkoutPrice && (
              <p style={{ fontSize: '11px', color: '#DC2626', marginTop: '8px' }}>
                Insufficient balance. <Link href="/customer/wallet" style={{ color: '#16C15D', fontWeight: 700 }}>Add money →</Link>
              </p>
            )}
          </div></>}

          <button onClick={handleSubmit} disabled={loading} className="btn-redesign-primary" style={{ width: '100%', justifyContent: 'center', padding: '14px' }}>
            {loading ? <><Loader size={16} /> Booking...</> : <>{model === 'FLEXY' ? 'Request Flexy ride' : 'Confirm booking'} <Check size={16} /></>}
          </button>
          <button onClick={() => setStep('confirm')} className="flow-secondary" style={{ width: '100%', marginTop: '8px' }}>Back to review</button>
        </div>}

      {step === 'result' && model === 'FLEXY' && flexyRideId && <div className="flow-success"><span className="flow-success-icon"><Check size={30} /></span><h2>Flexy ride requested</h2><p className="flow-muted">Your request is in progress. You will pay after the trip.</p><p className="flow-ticket-code">Ride ID: {flexyRideId}</p><Link href="/customer/book-ride" className="flow-primary" style={{ display: 'flex', justifyContent: 'center', marginTop: 20 }}>Track your ride <ArrowRight size={16} /></Link></div>}

      {/* Step 5: Result */}
      {step === 'result' && result && (
        <div>
          <div className="glass-card" style={{ padding: '24px', textAlign: 'center', marginBottom: '16px' }}>
            <Check size={48} color="#16C15D" style={{ margin: '0 auto 12px' }} />
            <h3 style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>Subscription Active!</h3>
            <p style={{ fontSize: '13px', color: '#64748B' }}>Your {modelInfo?.title} commute is booked.</p>
            <p className="flow-ticket-code" style={{ marginTop: 10 }}>Booking ID: {result.data?.subscription?._id || result.data?.subscription?.subscriptionId || 'Confirmed'}</p>

            {result.data?.assignment ? (
              <div style={{ textAlign: 'left', marginTop: '20px' }}>
                <p style={{ fontSize: '10px', fontWeight: 700, color: '#16C15D', textTransform: 'uppercase', marginBottom: '8px' }}>Assigned Driver</p>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '14px', background: '#F0FDF4', borderRadius: '12px' }}>
                  <Users size={22} color="#16C15D" />
                  <div>
                    <p style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>{result.data.assignment.driver.name}</p>
                    <p style={{ fontSize: '12px', color: '#475569' }}>
                      {result.data.assignment.driver.vehicleNumber} · {result.data.assignment.driver.vehicleModel}
                    </p>
                    <p style={{ fontSize: '11px', color: '#64748B', marginTop: '2px' }}>
                      Area: {result.data.assignment.area} · {result.data.assignment.distanceKm} km · Capacity: {result.data.assignment.driver.vehicleCapacity}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ marginTop: '16px', padding: '12px', background: '#FFF7ED', borderRadius: '10px', textAlign: 'left' }}>
                <p style={{ fontSize: '12px', color: '#92400E', fontWeight: 600 }}>No driver matched yet</p>
                <p style={{ fontSize: '11px', color: '#78716C', marginTop: '4px' }}>{result.data?.reason || 'Admin will manually assign a driver shortly.'}</p>
              </div>
            )}

            {(result.data.tripsGenerated?.length ?? 0) > 0 && (
              <div style={{ textAlign: 'left', marginTop: '16px' }}>
                <p style={{ fontSize: '10px', fontWeight: 700, color: '#3B82F6', textTransform: 'uppercase', marginBottom: '6px' }}>Upcoming Trips</p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {(result.data.tripsGenerated || []).map((date: string) => (
                    <span key={date} style={{ padding: '4px 10px', background: '#EFF6FF', borderRadius: '6px', fontSize: '11px', fontWeight: 600, color: '#2563EB' }}>{date}</span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <Link href="/customer/subscription" className="btn-redesign-primary" style={{ width: '100%', justifyContent: 'center', padding: '14px', textDecoration: 'none', display: 'flex' }}>
            View my Commuto
          </Link>
        </div>
      )}

      </div>

      {/* Location picker modal (search + current location + map) */}
      {locationPicker && (
        <LocationSelector
          type={locationPicker}
          initialAddress={locationPicker === 'pickup' ? pickup?.address : drop?.address}
          initialCoordinates={locationPicker === 'pickup' ? pickup?.coordinates : drop?.coordinates}
          onLocationSelect={handleLocationSelect}
          onCancel={() => setLocationPicker(null)}
        />
      )}

    </div>
  );
}
