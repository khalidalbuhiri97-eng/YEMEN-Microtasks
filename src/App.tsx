/**
 * Kasb Yemen (كسب اليمن) - Micro-tasks Earning Platform
 * Full-Stack Fintech Platform for Micro-Tasks & Remittances in Yemen
 */

import React, { useState, useEffect, useRef } from 'react';
import { supabase } from './api/supabase.ts';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { Navbar } from './components/layout/Navbar.tsx';
import { Hero } from './components/public/Hero.tsx';
import { HowItWorks } from './components/public/HowItWorks.tsx';
import { DashboardLayout } from './components/dashboard/DashboardLayout.tsx';
import { TasksView } from './components/dashboard/TasksView.tsx';
import { WalletView } from './components/dashboard/WalletView.tsx';
import { AdminDashboard } from './components/admin/AdminDashboard.tsx';
import { AdvertiserPortal } from './components/advertiser/AdvertiserPortal.tsx';
import { LegalModal } from './components/public/LegalPages.tsx';
import { OfferWallView } from './components/dashboard/OfferWallView.tsx';
import { OfflineIndicator } from './components/pwa/OfflineIndicator.tsx';
import { SplashScreen } from './components/common/SplashScreen.tsx';
import { HomeShortcutsStrip } from './components/home/HomeShortcutsStrip.tsx';
import { InfoCenter } from './components/public/InfoCenter.tsx';
import { YtEcosystemApp } from './yt-ecosystem/YtEcosystemApp.tsx';

import { ResetPasswordPage } from './components/auth/ResetPasswordPage.tsx';
import { EmailVerificationPage } from './components/auth/EmailVerificationPage.tsx';
import { Home, CheckSquare, Wallet, User, Shield, Megaphone } from 'lucide-react';

function isEmailVerificationLocation(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname === '/verify-email' || window.location.pathname === '/verify-email/';
}

function isResetPasswordLocation(): boolean {
  if (typeof window === 'undefined') return false;
  const normalizedPath = window.location.pathname.replace(/\/+$/, '') || '/';
  if (normalizedPath === '/reset-password') return true;
  return (
    window.location.hash.includes('type=recovery') ||
    window.location.search.includes('type=recovery')
  );
}

function MainApp() {
  const { user, isAdmin, openAuthModal } = useAuth();
  const [isResetPasswordRoute, setIsResetPasswordRoute] = useState<boolean>(() =>
    isResetPasswordLocation()
  );
  const [isEmailVerificationRoute, setIsEmailVerificationRoute] = useState<boolean>(() =>
    isEmailVerificationLocation()
  );
  const [currentTab, setCurrentTab] = useState<'home' | 'tasks' | 'wallet' | 'offerwall' | 'earn_ads' | 'how_it_works' | 'dashboard' | 'referrals' | 'settings' | 'advertiser' | 'admin' | 'ytcoin' | 'info_center'>('home');
  const [offerwallDefaultView, setOfferwallDefaultView] = useState<'hub' | 'wall' | 'gg-wall'>('hub');
  const [legalModalType, setLegalModalType] = useState<'terms' | 'privacy' | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [newTaskNotice, setNewTaskNotice] = useState<{ id: string; title: string } | null>(null);
  const seenTaskNoticeIds = useRef<Set<string>>(new Set());

  // Mobile pull-to-refresh: refresh the mounted page's data without reloading
  // the document, resetting navigation, or showing the launch splash screen.
  useEffect(() => {
    type PullStart = { startY: number; maxDistance: number; eligible: boolean };
    let pullStart: PullStart | null = null;
    let lastRefreshAt = 0;

    const findTopScrollableArea = (target: EventTarget | null): boolean => {
      let node = target instanceof Element ? target : null;
      while (node && node !== document.body && node !== document.documentElement) {
        const style = window.getComputedStyle(node);
        if (/(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) {
          return node.scrollTop <= 1;
        }
        node = node.parentElement;
      }
      const pageScroller = document.scrollingElement;
      return (pageScroller?.scrollTop ?? window.scrollY) <= 1;
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        pullStart = null;
        return;
      }
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], video, iframe')) {
        pullStart = null;
        return;
      }
      pullStart = {
        startY: event.touches[0].clientY,
        maxDistance: 0,
        eligible: findTopScrollableArea(target),
      };
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!pullStart?.eligible || event.touches.length !== 1) return;
      const distance = event.touches[0].clientY - pullStart.startY;
      if (distance <= 0) return;
      pullStart.maxDistance = Math.max(pullStart.maxDistance, distance);
      // Track the pull without cancelling the browser's native vertical scrolling.
      // overscroll-behavior-y on the page prevents the browser refresh gesture.
    };

    const finishPull = () => {
      if (!pullStart) return;
      const shouldRefresh = pullStart.eligible && pullStart.maxDistance >= 75;
      pullStart = null;
      const now = Date.now();
      if (!shouldRefresh || now - lastRefreshAt < 1500 || navigator.onLine === false) return;
      lastRefreshAt = now;
      // Only mounted views listening for this event reload their own Supabase data.
      window.dispatchEvent(new CustomEvent('kasb:sync_online'));
    };

    const cancelPull = () => { pullStart = null; };

    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    document.addEventListener('touchend', finishPull, { passive: true });
    document.addEventListener('touchcancel', cancelPull, { passive: true });

    return () => {
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', finishPull);
      document.removeEventListener('touchcancel', cancelPull);
    };
  }, []);

  // Realtime delivery with a lightweight polling fallback for mobile/network interruptions.
  useEffect(() => {
    if (currentTab !== 'home') return;
    let active = true;
    const startedAt = new Date().toISOString();
    let lastCheckedAt = startedAt;
    const deliverNotice = (row: { task_id?: string; title?: string }) => {
      if (!active || !row.task_id || seenTaskNoticeIds.current.has(row.task_id)) return;
      seenTaskNoticeIds.current.add(row.task_id);
      setNewTaskNotice({ id: row.task_id, title: row.title?.trim() || 'مهمة جديدة' });
    };

    const channel = supabase
      .channel('public-task-publication-notices')
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'task_publication_events',
      }, (payload) => {
        deliverNotice(payload.new as { task_id?: string; title?: string });
      })
      .subscribe((status, error) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('[YemenTask] Realtime task notice channel:', status, error);
        }
      });

    const pollForMissedEvents = async () => {
      const queryFrom = lastCheckedAt;
      const checkedAt = new Date().toISOString();
      const { data, error } = await supabase
        .from('task_publication_events')
        .select('task_id,title,created_at')
        .gt('created_at', queryFrom)
        .order('created_at', { ascending: true })
        .limit(20);
      if (!active) return;
      if (error) {
        console.warn('[YemenTask] Task notice fallback check failed:', error.message);
        return;
      }
      lastCheckedAt = checkedAt;
      (data || []).forEach((row) => deliverNotice(row as { task_id?: string; title?: string }));
    };

    const pollId = window.setInterval(() => { void pollForMissedEvents(); }, 4000);
    return () => {
      active = false;
      window.clearInterval(pollId);
      void supabase.removeChannel(channel);
    };
  }, [currentTab]);

  useEffect(() => {
    if (!newTaskNotice) return;
    const timeout = window.setTimeout(() => setNewTaskNotice(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [newTaskNotice]);
  
  // Dark mode handler adhering to §1.F
  const [isDark, setIsDark] = useState<boolean>(() => {
    return localStorage.getItem('kasb_theme') === 'dark';
  });

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('kasb_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('kasb_theme', 'light');
    }
  }, [isDark]);

  useEffect(() => {
    const handleAuthSuccess = (event: Event) => {
      const loggedUser = (event as CustomEvent)?.detail?.user;
      if (!loggedUser) return;
      if (loggedUser.role === 'advertiser') {
        setCurrentTab('advertiser');
      } else if (loggedUser.role === 'admin' || loggedUser.id === 'b643e5d1-85e8-44d3-bdee-40ff56670e10') {
        setCurrentTab('admin');
      } else {
        setCurrentTab('dashboard');
      }
    };
    window.addEventListener('kasb:auth_success', handleAuthSuccess);
    return () => window.removeEventListener('kasb:auth_success', handleAuthSuccess);
  }, []);

  useEffect(() => {
    if (!user && (currentTab === 'advertiser' || currentTab === 'admin' || currentTab === 'dashboard')) {
      setCurrentTab('home');
    } else if (user && currentTab === 'advertiser' && user.role !== 'advertiser') {
      setCurrentTab('dashboard');
    } else if (user && currentTab === 'admin' && !isAdmin) {
      setCurrentTab(user.role === 'advertiser' ? 'advertiser' : 'dashboard');
    }
  }, [user, isAdmin, currentTab]);

  const toggleDark = () => {
    setIsDark((prev) => !prev);
  };

  useEffect(() => {
    const syncRoute = () => {
      setIsResetPasswordRoute(isResetPasswordLocation());
      setIsEmailVerificationRoute(isEmailVerificationLocation());
    };
    const handleNavigateReset = () => setIsResetPasswordRoute(true);
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('kasb:navigate_reset_password', handleNavigateReset);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('kasb:navigate_reset_password', handleNavigateReset);
    };
  }, []);

  const exitResetPasswordRoute = (openLogin = false) => {
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, document.title, '/');
    }
    setIsResetPasswordRoute(false);
    setCurrentTab('home');
    if (openLogin) {
      openAuthModal('login');
    }
  };

  if (isEmailVerificationRoute) {
    return (
      <EmailVerificationPage
        onGoHome={() => {
          window.history.replaceState({}, document.title, '/');
          setIsEmailVerificationRoute(false);
          setCurrentTab('home');
        }}
      />
    );
  }

  if (isResetPasswordRoute) {
    return (
      <ResetPasswordPage
        onGoHome={() => exitResetPasswordRoute(false)}
        onGoLogin={() => exitResetPasswordRoute(true)}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors overflow-x-hidden w-full max-w-full">
      {currentTab === 'home' && newTaskNotice && (
        <button
          type="button"
          onClick={() => { setCurrentTab('tasks'); setNewTaskNotice(null); }}
          className="fixed top-[5.5rem] left-1/2 -translate-x-1/2 z-[90] w-[min(92vw,26rem)] rounded-2xl border border-emerald-200/70 dark:border-emerald-400/20 bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl shadow-xl shadow-emerald-950/10 px-4 py-3 text-right flex items-center gap-3"
          style={{ animation: 'yemenTaskNotice 5s ease both' }}
          aria-live="polite"
          aria-label="فتح المهام الجديدة"
        >
          <span className="shrink-0 w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center text-xl">✦</span>
          <span className="min-w-0 flex-1">
            <span className="block font-extrabold text-sm text-slate-900 dark:text-white">🎉 مهمة جديدة متاحة!</span>
            <span className="block text-xs text-slate-600 dark:text-slate-300 truncate mt-0.5">{newTaskNotice.title} — سارع بالمشاركة واربح المكافأة</span>
          </span>
          <span className="text-emerald-600 dark:text-emerald-400 text-xs font-bold shrink-0">عرض</span>
        </button>
      )}

      {/* Non-blocking Animated Splash Overlay & Offline Status Indicator */}
      <SplashScreen />
      <OfflineIndicator />

      {/* Top Bar Navigation */}
      {currentTab !== 'ytcoin' && currentTab !== 'earn_ads' && (
        <Navbar
          currentTab={currentTab}
          onNavigate={(tab) => {
            if (tab === 'privacy') setLegalModalType('privacy');
            else if (tab === 'terms') setLegalModalType('terms');
            else setCurrentTab(tab as any);
          }}
          isDark={isDark}
          onToggleDark={toggleDark}
        />
      )}

      {/* Main View Router */}
      <div className="flex-1 pb-16 md:pb-0">
        {currentTab === 'home' && (
          <main>
            <HomeShortcutsStrip onNavigate={(tab) => setCurrentTab(tab as any)} />
            <YtEcosystemApp compact user={user} isAdmin={isAdmin} onLogin={() => openAuthModal('login')} onOpen={() => setCurrentTab('ytcoin')} />
            <Hero
              onStartEarning={() => setCurrentTab('tasks')}
              onExploreTasks={() => setCurrentTab('tasks')}
              onGoToOfferWall={(provider) => {
                if (provider === 'clixwall') setOfferwallDefaultView('wall');
                else if (provider === 'offerwall-gg') setOfferwallDefaultView('gg-wall');
                else setOfferwallDefaultView('hub');
                setCurrentTab('offerwall');
              }}
            />
          </main>
        )}

        {currentTab === 'ytcoin' && (
          <div className="w-full h-full min-h-[100dvh]">
            <YtEcosystemApp user={user} isAdmin={isAdmin} onLogin={() => openAuthModal('login')} onExit={() => setCurrentTab('home')} />
          </div>
        )}

        {currentTab === 'earn_ads' && (
          <YtEcosystemApp user={user} isAdmin={isAdmin} onLogin={() => openAuthModal('login')} initialTab="mine" onExit={() => setCurrentTab('home')} />
        )}

        {currentTab === 'tasks' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <TasksView
              initialCategory={selectedCategory}
              onGoToSubmissions={() => setCurrentTab('dashboard')}
              onGoToWallet={() => setCurrentTab('wallet')}
            />
          </div>
        )}

        {currentTab === 'wallet' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <WalletView
              onGoToWithdraw={() => setCurrentTab('dashboard')}
              onGoToTasks={() => setCurrentTab('tasks')}
            />
          </div>
        )}

        {currentTab === 'offerwall' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <OfferWallView defaultView={offerwallDefaultView} />
          </div>
        )}

        {currentTab === 'how_it_works' && <HowItWorks onStart={() => setCurrentTab('tasks')} />}

        {currentTab === 'info_center' && (
          <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-4 sm:py-6">
            <InfoCenter onOpenTerms={() => setLegalModalType('terms')} onOpenPrivacy={() => setLegalModalType('privacy')} />
          </div>
        )}

        {currentTab === 'dashboard' && (
          <DashboardLayout
            onNavigateHome={() => setCurrentTab('home')}
          />
        )}

        {(currentTab === 'referrals' || currentTab === 'settings') && (
          <DashboardLayout
            initialSubTab={currentTab}
            onNavigateHome={() => setCurrentTab('home')}
          />
        )}

        {currentTab === 'advertiser' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <AdvertiserPortal onNavigateWallet={() => setCurrentTab('wallet')} />
          </div>
        )}

        {currentTab === 'admin' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <AdminDashboard />
          </div>
        )}
      </div>

      {/* Mobile Sticky Thumb Navigation Bar (§1.I 15% Mobile Sticky Cap) */}
      {currentTab !== 'ytcoin' && currentTab !== 'earn_ads' && (
        <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center justify-around text-[10px] font-bold">
        <button
          onClick={() => setCurrentTab('home')}
          className={`flex flex-col items-center gap-1 transition-colors ${
            currentTab === 'home' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
          }`}
        >
          <Home className="w-4 h-4" />
          <span>الرئيسية</span>
        </button>

        <button
          onClick={() => setCurrentTab('tasks')}
          className={`flex flex-col items-center gap-1 transition-colors ${
            currentTab === 'tasks' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
          }`}
        >
          <CheckSquare className="w-4 h-4" />
          <span>المهام</span>
        </button>

        <button
          onClick={() => setCurrentTab('wallet')}
          className={`flex flex-col items-center gap-1 transition-colors ${
            currentTab === 'wallet' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>المحفظة</span>
        </button>

        <button
          onClick={() => setCurrentTab('dashboard')}
          className={`flex flex-col items-center gap-1 transition-colors ${
            currentTab === 'dashboard' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
          }`}
        >
          <User className="w-4 h-4" />
          <span>لوحتي</span>
        </button>

        {user?.role === 'advertiser' && (
          <button
            onClick={() => setCurrentTab('advertiser')}
            className={`flex flex-col items-center gap-1 transition-colors ${
              currentTab === 'advertiser' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
            }`}
          >
            <Megaphone className="w-4 h-4" />
            <span>الحملات</span>
          </button>
        )}

        {isAdmin && (
          <button
            onClick={() => setCurrentTab('admin')}
            className={`flex flex-col items-center gap-1 transition-colors ${
              currentTab === 'admin' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
            }`}
          >
            <Shield className="w-4 h-4" />
            <span>الإدارة</span>
          </button>
        )}
      </div>
      )}

      {/* Legal & Terms Modal */}
      <LegalModal type={legalModalType} onClose={() => setLegalModalType(null)} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MainApp />
    </AuthProvider>
  );
}
