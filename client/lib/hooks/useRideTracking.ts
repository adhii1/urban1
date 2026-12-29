'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { api } from '@/lib/api/client';
import { API_BASE_URL, SOCKET_URL } from '@/lib/apiBase';
import { useCustomerStore } from '@/stores/customerStore';

export interface TrackedRide {
  _id: string;
  status: string;
  pickupIntent?: 'IMMEDIATE' | 'SCHEDULED';
  scheduledPickupAt?: string;
  requestedAt?: string;
  acceptedAt?: string;
  arrivedAt?: string;
  pickupAt?: string;
  completedAt?: string;
  pickupLocation: { address: string; coordinates: [number, number] };
  dropLocation: { address: string; coordinates: [number, number] };
  stops?: Array<{ address: string; coordinates: [number, number]; sequenceOrder?: number }>;
  acceptedDriverId?: {
    _id: string;
    name: string;
    phone?: string;
    vehicleNumber?: string;
    vehicleModel?: string;
    upiId?: string;
    currentLocation?: { coordinates: [number, number] };
  };
  otp?: { code?: string; verified?: boolean };
  fare?: {
    estimated?: number;
    final?: number;
    breakdown?: { baseFare: number; distanceCharge: number; timeCharge: number; nightCharge: number; surgeCharge: number };
    details?: { distanceKm?: number; durationMinutes?: number; rideClass?: string; rideClassName?: string };
  };
  payment?: { status?: string };
  flexySubscriptionId?: string;
  isRated?: boolean;
  cancellationFee?: number;
}

export interface DriverPosition {
  coordinates: [number, number];
  etaMinutes?: number;
  etaType?: 'pickup' | 'drop';
  distanceKm?: number;
  updatedAt: number;
}

const TERMINAL = ['COMPLETED', 'CANCELLED', 'EXPIRED'];

export function useRideTracking(rideId: string, { pollMs = 15000 }: { pollMs?: number } = {}) {
  const userId = useCustomerStore((state) => state.userId);
  const accessToken = useCustomerStore((state) => state.accessToken);
  const [ride, setRide] = useState<TrackedRide | null>(null);
  const [driverPosition, setDriverPosition] = useState<DriverPosition | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const rideRef = useRef<TrackedRide | null>(null);

  const refresh = useCallback(async () => {
    if (!rideId) return;
    try {
      const response = await api.get<TrackedRide>(`/rides/${rideId}`);
      setRide(response.data);
      setError('');
      const stored = response.data.acceptedDriverId?.currentLocation?.coordinates;
      if (stored) {
        setDriverPosition((previous) => previous && Date.now() - previous.updatedAt < 5000
          ? previous
          : { coordinates: stored, updatedAt: Date.now() });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this ride.');
    } finally {
      setLoading(false);
    }
  }, [rideId]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  useEffect(() => { rideRef.current = ride; }, [ride]);

  // Durable polling fallback keeps tracking alive if the socket drops.
  useEffect(() => {
    if (!rideId) return;
    const interval = window.setInterval(() => {
      const current = rideRef.current;
      if (current && TERMINAL.includes(current.status)) return;
      void refresh();
    }, pollMs);
    return () => window.clearInterval(interval);
  }, [pollMs, refresh, rideId]);

  useEffect(() => {
    if (!rideId || !userId) return;
    const socket = io(`${SOCKET_URL}/sockets/customer`, {
      auth: { token: accessToken, userId },
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));

    const merge = (patch: Partial<TrackedRide>) => {
      setRide((current) => current && current._id === rideId ? { ...current, ...patch } : current);
    };

    socket.on('ride:accepted', (data) => {
      if (data.rideRequestId !== rideId) return;
      merge({
        status: 'ACCEPTED',
        acceptedDriverId: data.driver ? { ...data.driver, _id: data.driver._id || data.driver.id } : undefined,
        otp: { code: data.otp },
        acceptedAt: new Date().toISOString(),
        pickupLocation: data.pickup || undefined,
        dropLocation: data.drop || undefined,
      });
      refresh();
    });
    socket.on('ride:driver-arriving', (data) => {
      if (data.rideRequestId !== rideId) return;
      merge({ status: 'DRIVER_ARRIVING' });
      if (data.etaMinutes) setDriverPosition((previous) => previous ? { ...previous, etaMinutes: data.etaMinutes, etaType: 'pickup' } : previous);
    });
    socket.on('ride:driver-arrived', (data) => {
      if (data.rideRequestId !== rideId) return;
      merge({ status: 'DRIVER_ARRIVING', arrivedAt: data.arrivedAt || new Date().toISOString() });
    });
    socket.on('ride:started', (data) => {
      if (data.rideRequestId && data.rideRequestId !== rideId) return;
      merge({ status: 'IN_PROGRESS', pickupAt: new Date().toISOString() });
    });
    socket.on('ride:completed', (data) => {
      if (data.rideRequestId !== rideId) return;
      setRide((current) => current && current._id === rideId ? {
        ...current,
        status: 'COMPLETED',
        completedAt: new Date().toISOString(),
        fare: {
          ...(current.fare || {}),
          final: data.fare?.final ?? current.fare?.final,
          breakdown: data.fare?.breakdown || current.fare?.breakdown,
          details: data.fare?.details || current.fare?.details,
        },
      } : current);
      refresh();
    });
    socket.on('ride:cancelled', (data) => {
      if (data.rideRequestId !== rideId) return;
      merge({ status: 'CANCELLED' });
      refresh();
    });
    socket.on('ride:rematching', (data) => {
      if (data.rideRequestId !== rideId) return;
      merge({ status: 'PENDING', acceptedDriverId: undefined, otp: undefined });
    });
    socket.on('driver:location:update', (data) => {
      if (data.coordinates?.length !== 2) return;
      const assignedDriverId = rideRef.current?.acceptedDriverId?._id;
      if (assignedDriverId && data.driverId && assignedDriverId.toString() !== data.driverId.toString()) return;
      setDriverPosition({
        coordinates: data.coordinates,
        etaMinutes: data.etaMinutes,
        etaType: data.etaType,
        distanceKm: data.distanceKm,
        updatedAt: Date.now(),
      });
      setRide((current) => current && current.acceptedDriverId ? {
        ...current,
        acceptedDriverId: { ...current.acceptedDriverId, currentLocation: { coordinates: data.coordinates } },
      } : current);
    });

    const refreshInterval = window.setInterval(() => {
      fetch(`${API_BASE_URL}/auth/refresh`, { method: 'POST', credentials: 'include' }).catch(() => {});
    }, 10 * 60 * 1000);

    return () => {
      window.clearInterval(refreshInterval);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [accessToken, refresh, rideId, userId]);

  return { ride, driverPosition, loading, error, connected, refresh };
}