'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BarChart3, Bell, BusFront, Check, CircleHelp, CreditCard, FileCheck2, Route, Send, Settings2, Users, WalletCards } from 'lucide-react';
import { useDriverEarnings, useDriverTrip, useDriverTrips, useDriverProfile } from '@/lib/hooks/useDriverQueries';
import { api } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

function PageHeading({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return <div className="mb-5 flex items-start justify-between gap-3"><div><Link href="/driver/dashboard" className="mb-2 inline-flex items-center gap-1 text-xs font-bold text-emerald-600 hover:text-emerald-700"><ArrowLeft className="size-3.5" /> Dashboard</Link><h1 className="text-xl font-extrabold text-slate-900">{title}</h1><p className="mt-1 text-sm text-slate-500">{description}</p></div>{action}</div>;
}

const darkCard = 'border-slate-200 bg-white text-slate-900 shadow-sm';

export function DriverEarningsPage() {
  const { data, isLoading, isError } = useDriverEarnings('week');
  return <div><PageHeading title="Earnings" description="Completed trips and rides from the last seven days." />
    {isError && <p role="alert" className="mb-4 text-sm text-red-600">Could not load earnings.</p>}
    <div className="grid gap-3 sm:grid-cols-3">{[
      { label: 'Recorded fares', value: isLoading ? '—' : `₹${(data?.totalEarnings || 0).toLocaleString('en-IN')}` },
      { label: 'Completed trips and rides', value: isLoading ? '—' : String(data?.totalTrips || 0) },
      { label: 'Distance', value: isLoading ? '—' : `${data?.totalDistance || 0} km` },
    ].map((item) => <Card key={item.label} className={darkCard}><CardContent className="p-5"><p className="text-xs font-semibold text-slate-500">{item.label}</p><p className="mt-3 text-2xl font-bold">{item.value}</p></CardContent></Card>)}</div>
    <Card className={`${darkCard} mt-4`}><CardContent className="p-5 text-sm text-slate-600">These are recorded fares for completed work. Payout status is managed by operations. For a payout question, <Link href="/driver/support" className="font-semibold text-emerald-700 underline">contact support</Link>.</CardContent></Card>
  </div>;
}

export function DriverRoutesPage() {
  const { data, isLoading, isError } = useDriverTrips(1, 50);
  const trip = useMemo(() => data?.data?.find((item) => item.status === 'IN_PROGRESS') || data?.data?.find((item) => item.status === 'SCHEDULED'), [data]);
  const stops = trip?.route?.stops || trip?.routeId?.stops || [];
  return <div><PageHeading title="Assigned route" description="Stops for your current or next assigned trip." />
    <Card className={darkCard}><CardHeader><CardTitle>{trip?.route?.name || trip?.routeId?.name || 'No route assigned'}</CardTitle><CardDescription>{trip?.status ? `Trip status: ${trip.status.replaceAll('_', ' ').toLowerCase()}` : 'Your route will appear when operations assigns a trip.'}</CardDescription></CardHeader><CardContent className="space-y-3">{isLoading ? <p>Loading route…</p> : isError ? <p role="alert">Could not load your route.</p> : stops.length ? stops.map((stop: { stopName?: string; name?: string; sequenceOrder?: number }, index: number) => <div key={stop.sequenceOrder || index} className="flex gap-3 rounded-lg border border-slate-200 p-3"><span className="font-bold text-emerald-700">{index + 1}</span><span>{stop.stopName || stop.name || 'Stop'}</span></div>) : <p className="text-sm text-slate-500">This trip has no fixed bus stops. Follow the customer pickups in Current Trip.</p>}{trip && <Link href="/driver/current-trip" className="inline-block rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white">Open guided trip</Link>}</CardContent></Card>
  </div>;
}

interface DriverNotification { _id: string; title: string; message: string; createdAt?: string; isRead?: boolean; isDeleted?: boolean; }

export function DriverNotificationsPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState('ALL');
  const notifications = useQuery({ queryKey: ['driver', 'notifications'], queryFn: () => api.get<DriverNotification[]>('/notifications'), select: (response) => response.data.filter((item) => !item.isDeleted) });
  const markRead = useMutation({ mutationFn: () => api.put('/notifications/read', { ids: [] }), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['driver', 'notifications'] }) });
  const remove = useMutation({ mutationFn: (id: string) => api.delete(`/notifications/${id}`), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['driver', 'notifications'] }) });
  const all = notifications.data || [];
  const displayed = filter === 'UNREAD' ? all.filter((item) => !item.isRead) : all;
  return <div><PageHeading title="Notifications center" description="Live trip, payout, and operations updates from your driver account." action={<Button variant="dark" size="sm" onClick={() => markRead.mutate()} disabled={markRead.isPending}>Mark all read</Button>} />
    <Tabs defaultValue="ALL" onValueChange={setFilter}><TabsList className="w-full justify-start overflow-x-auto bg-white/10"><TabsTrigger value="ALL">All alerts</TabsTrigger><TabsTrigger value="UNREAD">Unread</TabsTrigger></TabsList><TabsContent value={filter} className="space-y-3">{notifications.isLoading ? <p className="py-8 text-center text-sm text-slate-400">Loading notifications…</p> : notifications.isError ? <p className="py-8 text-center text-sm text-red-400">Unable to load notifications.</p> : displayed.map((item) => <Card key={item._id} className={`${darkCard} ${!item.isRead ? 'border-emerald-400/40 bg-emerald-400/[0.06]' : ''}`}><CardContent className="flex gap-3 p-4"><Bell className="mt-0.5 size-5 shrink-0 text-emerald-400" /><div className="flex-1"><div className="flex justify-between gap-2"><p className="text-sm font-bold">{item.title}</p>{!item.isRead && <span className="mt-1 size-2 rounded-full bg-emerald-400" />}</div><p className="mt-1 text-xs leading-5 text-slate-400">{item.message}</p><p className="mt-2 text-[10px] text-slate-500">{item.createdAt ? new Date(item.createdAt).toLocaleString('en-IN') : ''}</p></div><button aria-label="Delete notification" onClick={() => remove.mutate(item._id)} className="text-xs font-bold text-red-400">Delete</button></CardContent></Card>)}{!notifications.isLoading && !displayed.length && <p className="py-8 text-center text-sm text-slate-400">No alerts in this view.</p>}</TabsContent></Tabs>
  </div>;
}

export function DriverAnalyticsPage() {
  const { data, isLoading, isError } = useDriverEarnings('week');
  return <div><PageHeading title="Weekly activity" description="Recorded work from the last seven days." />
    {isError && <p role="alert" className="text-red-600">Could not load weekly activity.</p>}
    <div className="grid gap-3 sm:grid-cols-3">{[
      { label: 'Completed trips and rides', value: data?.totalTrips || 0 },
      { label: 'Distance', value: `${data?.totalDistance || 0} km` },
      { label: 'Time on trips', value: `${data?.totalDuration || 0} min` },
    ].map((item) => <Card key={item.label} className={darkCard}><CardContent className="p-5"><p className="text-sm text-slate-500">{item.label}</p><p className="mt-3 text-2xl font-bold">{isLoading ? '—' : item.value}</p></CardContent></Card>)}</div>
  </div>;
}

export function DriverManagementPage({ section }: { section: 'vehicle' | 'documents' | 'settings' | 'support' }) {
  const { data: profile, isLoading: profileLoading } = useDriverProfile();
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('RIDE_ISSUE');
  const tickets = useQuery({ queryKey: ['driver', 'support'], queryFn: () => api.get<Array<{ _id: string; subject: string; status: string }>>('/support'), enabled: section === 'support', select: (response) => response.data });
  const documents = useQuery({ queryKey: ['driver', 'documents'], queryFn: () => api.get<{ documents: Record<string, { url?: string; verified?: boolean }> }>('/driver/documents'), enabled: section === 'documents', select: (response) => response.data.documents });
  const queryClient = useQueryClient();
  const ticketMutation = useMutation({ mutationFn: () => api.post('/support', { subject, description, category }), onSuccess: () => { setSubject(''); setDescription(''); queryClient.invalidateQueries({ queryKey: ['driver', 'support'] }); } });
  if (section === 'vehicle') return <div><PageHeading title="Vehicle details" description="Vehicle assigned by operations." /><Card className={darkCard}><CardContent className="space-y-3 p-5">{profileLoading ? 'Loading vehicle…' : <><p><strong>Registration:</strong> {profile?.vehicleNumber || 'Not set'}</p><p><strong>Model:</strong> {profile?.vehicleModel || 'Not set'}</p><p><strong>Passenger capacity:</strong> {profile?.vehicleCapacity ?? 'Not set'}</p><p className="text-sm text-slate-500">For corrections, contact operations through <Link href="/driver/support" className="text-emerald-700 underline">support</Link>.</p></>}</CardContent></Card></div>;
  if (section === 'documents') return <div><PageHeading title="Documents" description="Document status recorded by operations." /><Card className={darkCard}><CardContent className="space-y-3 p-5">{documents.isLoading ? 'Loading documents…' : documents.isError ? <p role="alert">Could not load documents.</p> : [['license', 'Driving licence'], ['vehicleRC', 'Vehicle registration'], ['insurance', 'Insurance']].map(([key, label]) => { const doc = documents.data?.[key]; return <div key={key} className="flex justify-between gap-3 border-b border-slate-200 pb-2"><span>{label}</span><strong>{doc?.url ? doc.verified ? 'Verified' : 'Pending review' : 'Not uploaded'}</strong></div>; })}<p className="text-sm text-slate-500">To submit or replace a document, contact <Link href="/driver/support" className="text-emerald-700 underline">support</Link>.</p></CardContent></Card></div>;
  if (section === 'settings') return <div><PageHeading title="Driver settings" description="Account and operational details." /><Card className={darkCard}><CardContent className="space-y-3 p-5"><p>Account status: <strong>{profile?.status || 'Loading…'}</strong></p><p>UPI ID: <strong>{profile?.upiId || 'Not set'}</strong></p><p className="text-sm text-slate-500">Operations manages trip alerts and payout details. Request changes through <Link href="/driver/support" className="text-emerald-700 underline">support</Link>.</p></CardContent></Card></div>;
  return <div><PageHeading title="Driver support" description="Send a request to operations and track its status." /><Card className={darkCard}><CardContent className="p-5"><form className="space-y-3" onSubmit={(event) => { event.preventDefault(); ticketMutation.mutate(); }}><label className="block text-sm font-semibold">Topic<select className="mt-1 block w-full rounded-lg border border-slate-300 p-2" value={category} onChange={(event) => setCategory(event.target.value)}><option value="RIDE_ISSUE">Trip assistance</option><option value="PAYMENT">Payment or payout</option><option value="ACCOUNT">Vehicle or account</option><option value="SAFETY">Safety</option></select></label><label className="block text-sm font-semibold">Subject<input className="mt-1 block w-full rounded-lg border border-slate-300 p-2" value={subject} onChange={(event) => setSubject(event.target.value)} required maxLength={120} /></label><label className="block text-sm font-semibold">Message<textarea className="mt-1 block w-full rounded-lg border border-slate-300 p-2" value={description} onChange={(event) => setDescription(event.target.value)} required rows={4} /></label><Button type="submit" disabled={ticketMutation.isPending}>{ticketMutation.isPending ? 'Sending…' : 'Send request'}</Button>{ticketMutation.isSuccess && <p role="status" className="text-sm text-emerald-700">Request sent.</p>}{ticketMutation.isError && <p role="alert" className="text-sm text-red-600">Could not send the request.</p>}</form><h3 className="mt-6 font-bold">Your requests</h3>{tickets.isLoading ? <p>Loading…</p> : tickets.data?.length ? tickets.data.map((ticket) => <div key={ticket._id} className="mt-2 flex justify-between gap-3 border-b border-slate-200 py-2 text-sm"><span>{ticket.subject}</span><strong>{ticket.status.replaceAll('_', ' ')}</strong></div>) : <p className="mt-2 text-sm text-slate-500">No requests yet.</p>}</CardContent></Card></div>;
}

type ManifestEntryView = {
  _id?: string;
  customer?: { name?: string };
  pickupStop?: { stopName?: string };
  status?: string;
};

export function DriverPassengersPage({ tripId }: { tripId: string }) {
  const { data: trip, isLoading, isError } = useDriverTrip(tripId);
  const manifest = (trip?.manifest || []) as ManifestEntryView[];
  return <div><PageHeading title="Assigned passengers" description={`Trip #${tripId.slice(-8).toUpperCase()}`} /><Card className={darkCard}><CardHeader><CardTitle className="flex items-center gap-2"><Users className="size-4 text-emerald-400" /> Passenger manifest</CardTitle><CardDescription className="text-slate-400">Use Current Trip to board, drop, or mark a no-show.</CardDescription></CardHeader><CardContent className="space-y-3">{isLoading ? <p className="text-sm text-slate-400">Loading manifest…</p> : isError ? <p className="text-sm text-red-400">Unable to load the passenger manifest.</p> : manifest.length ? manifest.map((entry, index) => <div key={entry._id || index} className="flex items-center gap-3 rounded-xl border border-white/10 p-3"><div className="flex size-9 items-center justify-center rounded-full bg-emerald-400/15 text-sm font-bold text-emerald-400">{entry.customer?.name?.slice(0, 1) || 'P'}</div><div className="flex-1"><p className="text-sm font-bold">{entry.customer?.name || 'Passenger'}</p><p className="text-xs text-slate-400">Pickup: {entry.pickupStop?.stopName || 'Assigned stop'}</p></div><Badge variant="outline" className="border-white/10 bg-white/5 text-slate-300">{entry.status || 'PENDING'}</Badge></div>) : <p className="text-sm text-slate-400">No passengers are assigned to this trip yet.</p>}</CardContent></Card></div>;
}
