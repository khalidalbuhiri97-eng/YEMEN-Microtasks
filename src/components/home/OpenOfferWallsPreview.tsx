import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { ClixWallIcon } from '../common/ClixWallIcon.tsx';
import { ExternalLink, Layers, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { PlatformSmallAd } from '../ads/PlatformAdPlacements.tsx';

type WallState = {
  url: string;
  loading: boolean;
  error: string | null;
};

const initialWallState: WallState = { url: '', loading: true, error: null };

interface OpenOfferWallsPreviewProps { compact?: boolean; placementPrefix?: string; }

export const OpenOfferWallsPreview: React.FC<OpenOfferWallsPreviewProps> = ({ compact = false, placementPrefix = 'offer-preview' }) => {
  const { user } = useAuth();
  const [clixwall, setClixwall] = useState<WallState>(initialWallState);
  const [offerwallGg, setOfferwallGg] = useState<WallState>(initialWallState);

  const loadWalls = useCallback(async () => {
    if (!user) {
      setClixwall({ url: '', loading: false, error: 'سجّل الدخول لعرض العروض المخصصة لحسابك.' });
      setOfferwallGg({ url: '', loading: false, error: 'سجّل الدخول لعرض العروض المخصصة لحسابك.' });
      return;
    }

    setClixwall({ url: '', loading: true, error: null });
    setOfferwallGg({ url: '', loading: true, error: null });

    const [clixResult, ggResult] = await Promise.allSettled([
      api.getClixWallOfferWallUrl(),
      api.getOfferwallGgUrl(),
    ]);

    setClixwall(
      clixResult.status === 'fulfilled' && clixResult.value?.offerWallUrl
        ? { url: clixResult.value.offerWallUrl, loading: false, error: null }
        : {
            url: '',
            loading: false,
            error: clixResult.status === 'rejected'
              ? clixResult.reason?.message || 'تعذر تحميل حائط ClixWall.'
              : 'لم يصل رابط حائط ClixWall من الخادم.',
          }
    );
    setOfferwallGg(
      ggResult.status === 'fulfilled' && ggResult.value?.offerWallUrl
        ? { url: ggResult.value.offerWallUrl, loading: false, error: null }
        : {
            url: '',
            loading: false,
            error: ggResult.status === 'rejected'
              ? ggResult.reason?.message || 'تعذر تحميل Offerwall.GG.'
              : 'لم يصل رابط Offerwall.GG من الخادم.',
          }
    );
  }, [user]);

  useEffect(() => {
    void loadWalls();
  }, [loadWalls]);

  const renderWall = (
    name: 'ClixWall' | 'Offerwall.GG',
    state: WallState,
    provider: 'clixwall' | 'offerwall-gg'
  ) => {
    const isClixWall = provider === 'clixwall';
    const frameHeight = compact ? (isClixWall ? 210 : 225) : (isClixWall ? 420 : 460);
    return (
      <section className={`overflow-hidden rounded-3xl border bg-white shadow-md transition-shadow hover:shadow-lg dark:bg-slate-900 ${isClixWall ? 'border-emerald-200 dark:border-emerald-900/60' : 'border-cyan-200 dark:border-cyan-900/60'}`} dir="rtl">
        <header className={`flex flex-wrap items-center justify-between gap-2 border-b p-3 sm:p-4 ${isClixWall ? 'border-emerald-100 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/30' : 'border-cyan-100 bg-cyan-50/70 dark:border-cyan-900/50 dark:bg-cyan-950/30'}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
              {isClixWall ? <ClixWallIcon size={30} /> : <Layers className="h-7 w-7 text-cyan-600 dark:text-cyan-300" />}
            </span>
            <div>
              <h2 className={`${compact ? 'text-sm' : 'text-base'} font-black text-slate-900 dark:text-white`}>{name}</h2>
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                <ShieldCheck className={`h-3.5 w-3.5 ${isClixWall ? 'text-emerald-600' : 'text-cyan-600'}`} />
                <Sparkles className={`h-3.5 w-3.5 ${isClixWall ? 'text-emerald-600' : 'text-cyan-600'}`} /> نافذة العروض والمكافآت
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${isClixWall ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300' : 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/50 dark:text-cyan-300'}`}>
              {state.url ? 'متصل' : state.loading ? 'جارٍ الاتصال' : 'غير متاح'}
            </span>
            {state.url && (
              <a href={state.url} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1 rounded-lg px-3 py-2 text-[11px] font-bold text-white ${isClixWall ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-cyan-700 hover:bg-cyan-800'}`}>
                فتح مستقل <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </header>

        {state.loading ? (
          <div className="flex flex-col items-center justify-center gap-3 text-sm text-slate-500" style={{ minHeight: `${frameHeight}px` }}>
            <span className={`h-8 w-8 animate-spin rounded-full border-4 border-t-transparent ${isClixWall ? 'border-emerald-600' : 'border-cyan-600'}`} />
            جارٍ تحميل {name}...
          </div>
        ) : state.error ? (
          <div className="flex min-h-[120px] flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-300">{state.error}</p>
            <button type="button" onClick={() => void loadWalls()} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white dark:bg-slate-700">
              <RefreshCw className="h-4 w-4" /> إعادة المحاولة
            </button>
          </div>
        ) : (
          <iframe
            src={state.url}
            title={`${name} — عروض ومكافآت`}
            width="100%"
            height={frameHeight}
            frameBorder="0"
            allow="clipboard-write"
            referrerPolicy="strict-origin-when-cross-origin"
            loading={isClixWall ? 'eager' : 'lazy'}
            style={{ height: `${frameHeight}px` }}
            className="block w-full border-0 bg-white dark:bg-slate-950"
          />
        )}
      </section>
    );
  };

  if (!user || user.role === 'advertiser') return null;

  return (
    <section className={compact ? 'space-y-2' : 'space-y-4'} aria-label="حوائط العروض المفتوحة">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className={`${compact ? 'text-sm' : 'text-lg'} font-black text-slate-900 dark:text-white`}>العروض المتاحة لك الآن</h2>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">تصفّح العروض ومكافآتها مباشرة من هنا.</p>
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">جداران مفتوحان</span>
      </div>
      {renderWall('ClixWall', clixwall, 'clixwall')}
      <PlatformSmallAd placementId={`${placementPrefix}-between-walls`} className="my-1" />
      {renderWall('Offerwall.GG', offerwallGg, 'offerwall-gg')}
    </section>
  );
};
