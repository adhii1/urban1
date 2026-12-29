'use client';

import Link from 'next/link';
import { AlertCircle, ChevronRight, Headphones, Home, LockKeyhole, LogOut, MapPin, Pencil, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { useCustomerStore } from '@/stores/customerStore';
import { useCustomerProfile } from '@/lib/hooks/useCustomerQueries';
import { api, endSession } from '@/lib/api/client';
import LocationSelector from './LocationSelector';

type LocationType = 'pickup' | 'drop' | 'home';
type SavedLocation = { address?: string; coordinates?: number[] };

export default function CustomerProfilePage() {
  const { userName, mobileNumber, hasCustomPassword, logout } = useCustomerStore();
  const { data: profile, isLoading, isError, error, refetch } = useCustomerProfile();
  const [showLocationSelector, setShowLocationSelector] = useState<LocationType | null>(null);
  const [updatingLocation, setUpdatingLocation] = useState<LocationType | null>(null);
  const [saveError, setSaveError] = useState('');

  const handleLogout = async () => {
    await endSession();
    logout();
    window.location.href = '/customer';
  };

  const locations: Array<{ type: LocationType; label: string; location?: SavedLocation; icon: typeof Home }> = [
    { type: 'home', label: 'Home', location: profile?.homeLocation, icon: Home },
    { type: 'pickup', label: 'Pickup', location: profile?.pickupLocation, icon: MapPin },
    { type: 'drop', label: 'Drop', location: profile?.dropLocation, icon: MapPin },
  ];

  return <main className="customer-secondary-page profile-page">
    <div className="customer-page-heading"><span>YOUR ACCOUNT</span><h1>Profile</h1><p>Manage your saved places and preferences.</p></div>
    <section className="profile-identity" aria-label="Account details">
      <div className="profile-avatar" aria-hidden="true">{(userName || 'U')[0].toUpperCase()}</div>
      <div><h2>{userName || 'User'}</h2><p>+91 {mobileNumber || '—'}</p></div>
    </section>

    <section className="profile-section" aria-labelledby="saved-places-title">
      <div className="profile-section-heading"><h2 id="saved-places-title">Saved places</h2><p>These addresses help you book faster.</p></div>
      {isLoading ? <p className="profile-state">Loading saved places…</p> : isError ? <p className="profile-state error"><AlertCircle size={16} /> {error instanceof Error ? error.message : 'Could not load your profile.'}</p> : locations.map(({ type, label, location, icon: Icon }) => <div className="profile-place" key={type}>
        <span className="profile-place-icon"><Icon size={19} /></span>
        <span className="profile-place-copy"><strong>{label}</strong><small>{location?.address || 'Add a location'}</small></span>
        <button type="button" className="profile-place-edit" aria-label={`Edit ${label.toLowerCase()} location`} onClick={() => { setSaveError(''); setShowLocationSelector(type); }} disabled={Boolean(updatingLocation)}><Pencil size={16} /> Edit</button>
      </div>)}
      {saveError && <p className="profile-state error" role="alert">{saveError}</p>}
    </section>

    <nav className="profile-section profile-links" aria-label="Account links">
      <Link href="/customer/set-password"><LockKeyhole size={20} /><span><strong>Password</strong><small>{hasCustomPassword ? 'Change your sign-in password' : 'Add a password for faster sign-in'}</small></span><ChevronRight size={18} /></Link>
      <Link href="/customer/settings"><Settings2 size={20} /><span><strong>Settings</strong><small>Notifications and preferences</small></span><ChevronRight size={18} /></Link>
      <Link href="/customer/support"><Headphones size={20} /><span><strong>Help & Support</strong><small>Get help with a ride or account</small></span><ChevronRight size={18} /></Link>
    </nav>
    <button type="button" onClick={handleLogout} className="profile-logout"><LogOut size={19} /> Log out</button>

    {showLocationSelector && <LocationSelector
      type={showLocationSelector}
      initialAddress={showLocationSelector === 'home' ? profile?.homeLocation?.address : showLocationSelector === 'pickup' ? profile?.pickupLocation?.address : profile?.dropLocation?.address}
      initialCoordinates={showLocationSelector === 'home' ? profile?.homeLocation?.coordinates as number[] : showLocationSelector === 'pickup' ? profile?.pickupLocation?.coordinates as number[] : profile?.dropLocation?.coordinates as number[]}
      onLocationSelect={async (location) => {
        const selected = showLocationSelector;
        if (!selected) return;
        setUpdatingLocation(selected);
        setSaveError('');
        try {
          const locationKey = selected === 'pickup' ? 'pickupLocation' : selected === 'drop' ? 'dropLocation' : 'homeLocation';
          await api.put('/customer/profile', { [locationKey]: { address: location.address, coordinates: location.coordinates } });
          await refetch();
          setShowLocationSelector(null);
        } catch (saveLocationError) {
          setSaveError(saveLocationError instanceof Error ? saveLocationError.message : 'Could not save this location.');
        } finally {
          setUpdatingLocation(null);
        }
      }}
      onCancel={() => setShowLocationSelector(null)}
    />}
  </main>;
}
