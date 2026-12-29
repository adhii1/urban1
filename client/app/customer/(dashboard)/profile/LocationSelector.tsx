'use client';

import { useState, useEffect, useRef } from 'react';
import { X, Search, LocateFixed, MapPin, Loader2 } from 'lucide-react';
import dynamic from 'next/dynamic';

interface LocationSelectorProps {
  type: 'pickup' | 'drop' | 'home' | 'stop';
  initialAddress?: string;
  initialCoordinates?: number[];
  onLocationSelect: (location: { address: string; coordinates: [number, number] }) => void;
  onCancel: () => void;
}

const DEFAULT_LAT = 12.9716; // Bangalore
const DEFAULT_LNG = 77.5946;

// Dynamically import the map to avoid SSR issues with Leaflet
const LeafletMap = dynamic(() => import('./LeafletMap'), { ssr: false });

export default function LocationSelector({ type, initialAddress, initialCoordinates, onLocationSelect, onCancel }: LocationSelectorProps) {
  const [lat, setLat] = useState(initialCoordinates?.[1] || DEFAULT_LAT);
  const [lng, setLng] = useState(initialCoordinates?.[0] || DEFAULT_LNG);
  const [address, setAddress] = useState(initialAddress || '');
  const [hasSelection, setHasSelection] = useState(Boolean(initialCoordinates?.length));
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<Array<{ display_name: string; lat: string; lon: string }>>([]);
  const [searching, setSearching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Search using Nominatim (free OpenStreetMap geocoder, no API key)
  const searchLocation = async (query: string) => {
    if (!query.trim() || query.length < 3) { setSuggestions([]); return; }
    setSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&countrycodes=in&limit=5`,
        { headers: { 'Accept-Language': 'en' } }
      );
      const data = await res.json();
      setSuggestions(data || []);
    } catch {
      setSuggestions([]);
    } finally {
      setSearching(false);
    }
  };

  // Reverse geocode coordinates to address
  const reverseGeocode = async (latitude: number, longitude: number) => {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`,
        { headers: { 'Accept-Language': 'en' } }
      );
      const data = await res.json();
      if (data?.display_name) setAddress(data.display_name);
    } catch { /* keep existing address */ }
  };

  // Debounced search
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => searchLocation(searchQuery), 400);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [searchQuery]);

  const selectSuggestion = (item: { display_name: string; lat: string; lon: string }) => {
    const newLat = parseFloat(item.lat);
    const newLng = parseFloat(item.lon);
    setLat(newLat);
    setLng(newLng);
    setAddress(item.display_name);
    setHasSelection(true);
    setSuggestions([]);
    setSearchQuery('');
  };

  const handleMapClick = (newLat: number, newLng: number) => {
    setLat(newLat);
    setLng(newLng);
    setAddress(`${newLat.toFixed(5)}, ${newLng.toFixed(5)}`);
    setHasSelection(true);
    reverseGeocode(newLat, newLng);
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude);
        setLng(pos.coords.longitude);
        setAddress(`${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
        setHasSelection(true);
        reverseGeocode(pos.coords.latitude, pos.coords.longitude);
      },
      () => { /* silently fail */ }
    );
  };

  const handleConfirm = () => {
    if (!hasSelection) return;
    onLocationSelect({ address: address || `${lat.toFixed(6)}, ${lng.toFixed(6)}`, coordinates: [lng, lat] });
  };

  const typeLabel = type === 'drop' ? 'destination' : type === 'stop' ? 'stop' : type === 'home' ? 'home' : 'pickup';
  const typeColor = type === 'drop' ? '#263f49' : type === 'stop' ? '#a47636' : '#0e7957';

  return (
    <div className="location-dialog-backdrop" onClick={onCancel}>
      <div className="location-dialog" role="dialog" aria-modal="true" aria-label={`Choose ${typeLabel}`} onClick={(event) => event.stopPropagation()}>
        <header className="location-dialog-header"><div><span>SET YOUR ROUTE</span><h3>Choose {typeLabel}</h3><p>Search for a place or select it on the map.</p></div><button type="button" onClick={onCancel} aria-label="Close location picker"><X size={21} /></button></header>
        <div className="location-dialog-search"><Search size={18} /><input type="search" aria-label="Search for a place" placeholder="Search for a place or address" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} />{searching && <Loader2 size={17} className="spin" />}{!searching && <button type="button" onClick={handleUseMyLocation} aria-label="Use my current location" title="Use my current location"><LocateFixed size={19} /></button>}
          {suggestions.length > 0 && <div className="location-dialog-suggestions">{suggestions.map((item, index) => <button type="button" key={`${item.lat}-${item.lon}-${index}`} onClick={() => selectSuggestion(item)}><MapPin size={16} /><span>{item.display_name}</span></button>)}</div>}
        </div>
        <div className="location-dialog-map"><LeafletMap lat={lat} lng={lng} onMapClick={handleMapClick} markerColor={typeColor} markerVisible={hasSelection} /></div>
        <footer className="location-dialog-footer"><div><small>SELECTED LOCATION</small><strong>{hasSelection ? address || `${lat.toFixed(5)}, ${lng.toFixed(5)}` : 'Search or tap the map to choose a location'}</strong></div><button type="button" disabled={!hasSelection} onClick={handleConfirm}>Confirm {typeLabel}<MapPin size={17} /></button></footer>
      </div>
    </div>
  );
}
