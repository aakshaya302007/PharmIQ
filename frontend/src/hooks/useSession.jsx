import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, ensureSession } from '../services/api';

const SessionContext = createContext(null);

export function SessionProvider({ children }) {
  const [session, setSession] = useState(null);
  const [facilities, setFacilities] = useState([]);
  const [selectedFacility, setSelectedFacility] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const bootstrap = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const sess = await ensureSession();
      const [current, facRes] = await Promise.all([api.getCurrentSession(), api.getFacilities()]);
      setSession({ ...sess, ...current });
      setFacilities(facRes.items || []);
    } catch (err) {
      setError(err.message || 'Failed to initialize demo session');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const triggerRefresh = useCallback(async () => {
    try {
      const [current, facRes] = await Promise.all([api.getCurrentSession(), api.getFacilities()]);
      setSession((prev) => ({ ...(prev || {}), ...current }));
      setFacilities(facRes.items || []);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err.message || 'Refresh failed');
    }
  }, []);

  const resetDemo = useCallback(
    async (datasetMode = 'standard') => {
      setLoading(true);
      try {
        await api.resetSession(datasetMode);
        setSelectedFacility('all');
        await triggerRefresh();
      } catch (err) {
        setError(err.message || 'Failed to reset demo session');
      } finally {
        setLoading(false);
      }
    },
    [triggerRefresh]
  );

  return (
    <SessionContext.Provider
      value={{
        session,
        facilities,
        selectedFacility,
        setSelectedFacility,
        loading,
        error,
        refreshTick,
        triggerRefresh,
        resetDemo,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession must be used inside SessionProvider');
  }
  return ctx;
}
