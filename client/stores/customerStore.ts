import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface CustomerState {
  userName: string | null;
  mobileNumber: string | null;
  userRole: string | null;
  userId: string | null;
  accessToken: string | null;
  isLoggedIn: boolean;
  hasCustomPassword: boolean;

  setAuth: (authData: {
    userName: string;
    mobileNumber: string;
    userRole: string;
    userId: string;
    accessToken?: string;
    hasCustomPassword?: boolean;
  }) => void;
  setUserInfo: (info: {
    userName: string;
    mobileNumber: string;
    userRole: string;
    userId: string;
    hasCustomPassword?: boolean;
  }) => void;
  clearAccessToken: () => void;
  logout: () => void;
}

export const useCustomerStore = create<CustomerState>()(
  persist(
    (set) => ({
      userName: null,
      mobileNumber: null,
      userRole: null,
      userId: null,
      accessToken: null,
      isLoggedIn: false,
      hasCustomPassword: false,

      setAuth: (authData) => set({
        userName: authData.userName,
        mobileNumber: authData.mobileNumber,
        userRole: authData.userRole,
        userId: authData.userId,
        accessToken: authData.accessToken || null,
        isLoggedIn: true,
        hasCustomPassword: authData.hasCustomPassword || false,
      }),

      setUserInfo: (info) => set((state) => ({
        userName: info.userName,
        mobileNumber: info.mobileNumber,
        userRole: info.userRole,
        userId: info.userId,
        hasCustomPassword: info.hasCustomPassword ?? state.hasCustomPassword,
      })),

      clearAccessToken: () => set({ accessToken: null }),

      logout: () => set({
        userName: null,
        mobileNumber: null,
        userRole: null,
        userId: null,
        accessToken: null,
        isLoggedIn: false,
        hasCustomPassword: false,
      }),
    }),
    {
      name: 'customer-storage',
      version: 2,
      partialize: (state) => ({
        userName: state.userName,
        mobileNumber: state.mobileNumber,
        userRole: state.userRole,
        userId: state.userId,
        accessToken: state.accessToken,
        isLoggedIn: state.isLoggedIn,
        hasCustomPassword: state.hasCustomPassword,
      }),
      migrate: (persistedState: unknown, version) => {
        if (version < 2 && persistedState && typeof persistedState === 'object') {
          const persisted = persistedState as { state?: Record<string, unknown> };
          const state = { ...(persisted.state || {}) };
          delete state.accessToken;
          delete state.refreshToken;
          return { ...persisted, state };
        }
        return persistedState;
      },
    }
  )
);
