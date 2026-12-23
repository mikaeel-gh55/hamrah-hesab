import React, { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, firebaseLogOut } from './lib/firebase.ts';
import { apiRequest, clearAuthState, getAuthMode, setFirebaseAuthMode } from './lib/api.ts';
import { AppShell, type ScreenRoute } from './components/AppShell.tsx';
import { Banner, LoadingState } from './components/UI.tsx';
import type { AuthUser } from './shared/types.ts';

import { LoginScreen } from './screens/LoginScreen.tsx';
import { DashboardScreen } from './screens/DashboardScreen.tsx';
import { CheckListScreen } from './screens/CheckListScreen.tsx';
import { RegisterCheckScreen } from './screens/RegisterCheckScreen.tsx';
import { CheckDetailsScreen } from './screens/CheckDetailsScreen.tsx';
import { CheckAssignmentScreen } from './screens/CheckAssignmentScreen.tsx';
import { CollectionBouncedScreen } from './screens/CollectionBouncedScreen.tsx';
import { AccountsScreen } from './screens/AccountsScreen.tsx';
import { TransactionsScreen } from './screens/TransactionsScreen.tsx';
import { InvestorsScreen } from './screens/InvestorsScreen.tsx';
import { CustomersScreen } from './screens/CustomersScreen.tsx';
import { ColleaguesScreen } from './screens/ColleaguesScreen.tsx';
import { InstallmentContractsScreen } from './screens/InstallmentContractsScreen.tsx';
import { ReportsScreen } from './screens/ReportsScreen.tsx';
import { ApprovalCenterScreen } from './screens/ApprovalCenterScreen.tsx';
import { UserProfileScreen } from './screens/UserProfileScreen.tsx';
import { MoreSettingsScreen } from './screens/MoreSettingsScreen.tsx';
import { InvestorPortalScreen } from './screens/InvestorPortalScreen.tsx';

const CONTEXTUAL_TITLES: Partial<Record<ScreenRoute, string>> = {
  'check-new': 'ثبت چک جدید',
  'check-edit': 'ویرایش چک',
  'check-detail': 'جزئیات چک',
  'check-assignment': 'واگذاری چک به سرمایه‌گذار',
  'collection-bounced': 'وصول و چک‌های برگشتی',
  transactions: 'دفتر تراکنش‌های مالی',
  customers: 'مشتریان',
  colleagues: 'همکاران تجاری',
  contracts: 'قراردادهای فروش اقساطی',
  approvals: 'مرکز تاییدها',
  profile: 'پروفایل کاربری',
};

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const [route, setRoute] = useState<ScreenRoute>('dashboard');
  const [history, setHistory] = useState<ScreenRoute[]>([]);
  const [selectedCheckId, setSelectedCheckId] = useState<number | null>(null);
  const [selectedInvestorId, setSelectedInvestorId] = useState<number | null>(null);

  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [businessName, setBusinessName] = useState('همراه حساب');
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(false);

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  // Listen for Firebase Google Sign-In sessions (custom session logins live in JS memory only)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (getAuthMode() === 'session') {
        setBooting(false);
        return;
      }
      if (!fbUser) {
        setBooting(false);
        return;
      }
      try {
        setFirebaseAuthMode();
        const res = await apiRequest<{ user: AuthUser }>('/api/auth/me');
        setUser(res.user);
        setAuthError(null);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'حساب گوگل شما دسترسی مجاز ندارد.');
        await firebaseLogOut().catch(() => {});
        clearAuthState();
        setUser(null);
      } finally {
        setBooting(false);
      }
    });
    return () => unsub();
  }, []);

  const navigate = (next: ScreenRoute) => {
    setGlobalNotice(null);
    setHistory((prev) => [...prev.slice(-10), route]);
    setRoute(next);
  };

  const goBack = () => {
    setGlobalNotice(null);
    setHistory((prev) => {
      if (prev.length === 0) {
        setRoute('dashboard');
        return [];
      }
      const next = prev[prev.length - 1];
      setRoute(next);
      return prev.slice(0, -1);
    });
  };

  const openCheckDetail = (checkId: number) => {
    setSelectedCheckId(checkId);
    navigate('check-detail');
  };

  const handleLogout = async () => {
    await firebaseLogOut().catch(() => {});
    clearAuthState();
    setUser(null);
    setRoute('dashboard');
    setHistory([]);
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-light-surface dark:bg-dark-surface flex items-center justify-center">
        <LoadingState text="در حال آماده‌سازی همراه حساب..." />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-light-surface-container-low dark:bg-dark-background">
        {authError && (
          <div className="max-w-md mx-auto pt-4 px-4">
            <Banner tone="error">{authError}</Banner>
          </div>
        )}
        <LoginScreen
          onAuthenticated={(u) => {
            setAuthError(null);
            setUser(u);
            setRoute('dashboard');
            setHistory([]);
          }}
        />
      </div>
    );
  }

  // Strictly isolate INVESTOR logins to their own portal — never mount staff shell or screens
  if (user.role === 'INVESTOR') {
    return (
      <InvestorPortalScreen
        user={user}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onLogout={handleLogout}
      />
    );
  }

  const contextualTitle = CONTEXTUAL_TITLES[route];

  return (
    <AppShell
      user={user}
      route={route}
      onNavigate={(r) => {
        if (r === 'check-assignment') {
          setSelectedCheckId(null);
          setSelectedInvestorId(null);
        }
        navigate(r);
      }}
      pendingApprovalsCount={pendingApprovalsCount}
      businessName={businessName}
      darkMode={darkMode}
      onToggleDarkMode={() => setDarkMode((d) => !d)}
      contextualTitle={contextualTitle}
      contextualBack={contextualTitle ? goBack : undefined}
      showBottomNav={!['check-new', 'check-edit'].includes(route)}
    >
      {globalNotice && <Banner tone="success">{globalNotice}</Banner>}

      {route === 'dashboard' && (
        <DashboardScreen
          user={user}
          onNavigate={navigate}
          onPendingCountChange={setPendingApprovalsCount}
          onBusinessNameChange={setBusinessName}
        />
      )}

      {route === 'checks' && (
        <CheckListScreen
          onNewCheck={() => navigate('check-new')}
          onSelectCheck={openCheckDetail}
        />
      )}

      {route === 'check-new' && (
        <RegisterCheckScreen
          user={user}
          onSaved={(checkId, notice) => {
            setSelectedCheckId(checkId);
            setGlobalNotice(notice ?? 'چک جدید با موفقیت ثبت شد.');
            setRoute('check-detail');
          }}
          onCancel={goBack}
        />
      )}

      {route === 'check-edit' && selectedCheckId && (
        <RegisterCheckScreen
          user={user}
          editCheckId={selectedCheckId}
          onSaved={(checkId, notice) => {
            setSelectedCheckId(checkId);
            setGlobalNotice(notice ?? 'تغییرات ذخیره شد.');
            setRoute('check-detail');
          }}
          onCancel={goBack}
        />
      )}

      {route === 'check-detail' && selectedCheckId && (
        <CheckDetailsScreen
          user={user}
          checkId={selectedCheckId}
          onEdit={() => navigate('check-edit')}
          onAssign={() => {
            setSelectedInvestorId(null);
            navigate('check-assignment');
          }}
          onOpenBounced={() => navigate('collection-bounced')}
          onDeleted={(msg) => {
            setGlobalNotice(msg);
            setRoute('checks');
          }}
        />
      )}

      {route === 'check-assignment' && (
        <CheckAssignmentScreen
          user={user}
          initialCheckId={selectedCheckId}
          initialInvestorId={selectedInvestorId}
          onAssigned={(msg) => setGlobalNotice(msg)}
        />
      )}

      {route === 'collection-bounced' && (
        <CollectionBouncedScreen
          user={user}
          onOpenCheck={openCheckDetail}
        />
      )}

      {route === 'accounts' && (
        <AccountsScreen user={user} onNavigate={navigate} />
      )}

      {route === 'transactions' && <TransactionsScreen user={user} />}

      {route === 'investors' && (
        <InvestorsScreen
          user={user}
          onAssignForInvestor={(invId) => {
            setSelectedCheckId(null);
            setSelectedInvestorId(invId);
            navigate('check-assignment');
          }}
        />
      )}

      {route === 'customers' && (
        <CustomersScreen user={user} onOpenCheck={openCheckDetail} />
      )}

      {route === 'colleagues' && (
        <ColleaguesScreen onOpenCheck={openCheckDetail} />
      )}

      {route === 'contracts' && (
        <InstallmentContractsScreen onOpenCheck={openCheckDetail} />
      )}

      {route === 'reports' && <ReportsScreen />}

      {route === 'approvals' && (
        <ApprovalCenterScreen
          user={user}
          onCountChanged={setPendingApprovalsCount}
        />
      )}

      {route === 'profile' && (
        <UserProfileScreen user={user} onLogout={handleLogout} />
      )}

      {route === 'more' && (
        <MoreSettingsScreen
          user={user}
          pendingApprovalsCount={pendingApprovalsCount}
          onNavigate={navigate}
          onSettingsUpdated={setBusinessName}
        />
      )}
    </AppShell>
  );
}
