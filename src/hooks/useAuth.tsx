import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import type {
  AuthState,
  BeneficiaryRecord,
  ProviderRecord,
  UserProfile,
} from '../types/auth';
import { fetchVerifiedProfile, signOutUser } from '../services/auth/authService';
import { getSupabaseClient } from '../services/auth/supabaseClient';
import { toErrorMessage } from '../utils/errorMessage';

export interface OAuthProfileDefaults {
  fullName: string;
  email: string;
  avatarUrl: string | null;
}

export interface AuthContextValue {
  state: AuthState;
  oauthDefaults: OAuthProfileDefaults | null;
  refreshSessionAndProfile: () => Promise<UserProfile | null>;
  applyVerifiedProfile: (
    profile: UserProfile,
    linkedRecords?: {
      providerRecord?: ProviderRecord | null;
      beneficiaryRecord?: BeneficiaryRecord | null;
    }
  ) => void;
  signOut: () => Promise<void>;
  dismissSessionExpired: () => void;
}

const INITIAL_STATE: AuthState = {
  status: 'loading',
  userId: null,
  email: null,
  profile: null,
  providerRecord: null,
  beneficiaryRecord: null,
  accessToken: null,
  errorMessage: null,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(INITIAL_STATE);
  const [oauthDefaults, setOAuthDefaults] = useState<OAuthProfileDefaults | null>(null);

  const manualSignOutRef = useRef(false);
  const hadActiveSessionRef = useRef(false);

  const hydrateFromSession = useCallback(async (session: Session | null): Promise<UserProfile | null> => {
    if (!session || !session.user) {
      const expired = hadActiveSessionRef.current && !manualSignOutRef.current;
      hadActiveSessionRef.current = false;
      manualSignOutRef.current = false;
      setOAuthDefaults(null);
      setState({
        status: expired ? 'session_expired' : 'unauthenticated',
        userId: null,
        email: null,
        profile: null,
        providerRecord: null,
        beneficiaryRecord: null,
        accessToken: null,
        errorMessage: expired
          ? 'Your session has expired. Please sign in again to continue.'
          : null,
      });
      return null;
    }

    hadActiveSessionRef.current = true;
    const verification = await fetchVerifiedProfile(session.access_token, session.user.id);

    if (verification.error === 'SESSION_EXPIRED') {
      const supabase = getSupabaseClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
      hadActiveSessionRef.current = false;
      setOAuthDefaults(null);
      setState({
        status: 'session_expired',
        userId: null,
        email: null,
        profile: null,
        providerRecord: null,
        beneficiaryRecord: null,
        accessToken: null,
        errorMessage: 'Your session has expired. Please sign in again to continue.',
      });
      return null;
    }

    if (verification.error || !verification.data) {
      setState({
        status: 'unauthenticated',
        userId: null,
        email: null,
        profile: null,
        providerRecord: null,
        beneficiaryRecord: null,
        accessToken: null,
        errorMessage: toErrorMessage(verification.error, 'Unable to verify your account.'),
      });
      return null;
    }

    if (verification.data.needsProfile || !verification.data.profile) {
      setOAuthDefaults(
        verification.data.oauthDefaults ?? {
          fullName: '',
          email: session.user.email ?? '',
          avatarUrl: null,
        }
      );
      setState({
        status: 'needs_profile',
        userId: session.user.id,
        email: session.user.email ?? null,
        profile: null,
        providerRecord: null,
        beneficiaryRecord: null,
        accessToken: session.access_token,
        errorMessage: null,
      });
      return null;
    }

    const { profile, providerRecord, beneficiaryRecord } = verification.data;
    setOAuthDefaults(null);

    if (profile.account_status === 'suspended') {
      setState({
        status: 'suspended',
        userId: session.user.id,
        email: session.user.email ?? profile.email,
        profile,
        providerRecord,
        beneficiaryRecord,
        accessToken: session.access_token,
        errorMessage: 'Your account is currently suspended. Contact a RELIEFWEAVE administrator.',
      });
      return profile;
    }

    setState({
      status: 'authenticated',
      userId: session.user.id,
      email: session.user.email ?? profile.email,
      profile,
      providerRecord,
      beneficiaryRecord,
      accessToken: session.access_token,
      errorMessage: null,
    });
    return profile;
  }, []);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setState({
        status: 'unauthenticated',
        userId: null,
        email: null,
        profile: null,
        providerRecord: null,
        beneficiaryRecord: null,
        accessToken: null,
        errorMessage: null,
      });
      return;
    }

    let isMounted = true;

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!isMounted) {
        return;
      }
      if (error) {
        setState({
          status: 'session_expired',
          userId: null,
          email: null,
          profile: null,
          providerRecord: null,
          beneficiaryRecord: null,
          accessToken: null,
          errorMessage: 'Your previous session could not be restored. Please sign in again.',
        });
        return;
      }
      void hydrateFromSession(data.session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) {
        return;
      }
      if (event === 'PASSWORD_RECOVERY') {
        setState((prev) => ({
          ...prev,
          status: 'unauthenticated',
          userId: session?.user.id ?? null,
          email: session?.user.email ?? null,
          accessToken: session?.access_token ?? null,
          errorMessage: null,
        }));
        return;
      }
      void hydrateFromSession(session);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [hydrateFromSession]);

  const refreshSessionAndProfile = useCallback(async (): Promise<UserProfile | null> => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return null;
    }
    const { data } = await supabase.auth.getSession();
    return hydrateFromSession(data.session);
  }, [hydrateFromSession]);

  const applyVerifiedProfile = useCallback(
    (
      profile: UserProfile,
      linkedRecords?: {
        providerRecord?: ProviderRecord | null;
        beneficiaryRecord?: BeneficiaryRecord | null;
      }
    ) => {
      setOAuthDefaults(null);
      setState((prev) => ({
        ...prev,
        status: profile.account_status === 'suspended' ? 'suspended' : 'authenticated',
        profile,
        providerRecord: linkedRecords?.providerRecord ?? prev.providerRecord,
        beneficiaryRecord: linkedRecords?.beneficiaryRecord ?? prev.beneficiaryRecord,
        errorMessage: null,
      }));
    },
    []
  );

  const signOut = useCallback(async () => {
    manualSignOutRef.current = true;
    await signOutUser();
    hadActiveSessionRef.current = false;
    setOAuthDefaults(null);
    setState({
      status: 'unauthenticated',
      userId: null,
      email: null,
      profile: null,
      providerRecord: null,
      beneficiaryRecord: null,
      accessToken: null,
      errorMessage: null,
    });
  }, []);

  const dismissSessionExpired = useCallback(() => {
    setState((prev) => ({
      ...prev,
      status: prev.status === 'session_expired' ? 'unauthenticated' : prev.status,
      errorMessage: null,
    }));
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      oauthDefaults,
      refreshSessionAndProfile,
      applyVerifiedProfile,
      signOut,
      dismissSessionExpired,
    }),
    [
      state,
      oauthDefaults,
      refreshSessionAndProfile,
      applyVerifiedProfile,
      signOut,
      dismissSessionExpired,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}
