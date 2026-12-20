import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { ExternalLink, RefreshCw, ShieldCheck, Coins, CheckCircle2 } from 'lucide-react';
import { formatYer } from '../../../shared/money.ts';

type RewardRow = { id: string; transaction_id: string; status: 'credited' | 'reversed'; offer_name?: string | null; offer_type?: string | null; reward_amount: number; created_at: string };
export const OfferwallMeHomeCard: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { user } = useAuth();
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rewards, setRewards] = useState<RewardRow[]>([]);
  const [summary, setSummary] = useState({ totalYerCredited: 0, offersCount: 0, reversedCount: 0 });
  const [historyOpen, setHistoryOpen] = useState(false);
  const load = useCallback(async () => {
    if (!user || user.role === 'advertiser') { setLoading(false); return; }
    setLoading(true); setError(null);
    try { const result = await api.getOfferwallMeUrl(); setUrl(result.offerWallUrl); }
    catch (e: any) { setUrl(''); setError(e?.message || 'تعذر تحميل Offerwall.me.'); }
    finally { setLoading(false); }
  }, [user]);
  const loadRewards = useCallback(async () => {
    if (!user || user.role === 'advertiser') return;
    try { const result = await api.getOfferwallMeRewards(); setRewards(result.rewards || []); setSummary(result.summary || { totalYerCredited: 0, offersCount: 0, reversedCount: 0 }); } catch {}
  }, [user]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadRewards(); }, [loadRewards]);
  if (!user || user.role === 'advertiser') return null;
  const height = compact ? 260 : 560;
  return (
    <section className="overflow-hidden rounded-3xl border border-violet-200 bg-white shadow-md dark:border-violet-900/60 dark:bg-slate-900" dir="rtl">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-violet-100 bg-violet-50/80 p-3 dark:border-violet-900/50 dark:bg-violet-950/30 sm:p-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-violet-700 shadow-sm dark:bg-slate-800 dark:text-violet-300"><Coins className="h-6 w-6" /></span>
          <div><h2 className="font-black text-slate-900 dark:text-white">Offerwall.me</h2><p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300"><ShieldCheck className="h-3.5 w-3.5 text-violet-600" /> عروض ومهام بمكافآت الريال اليمني</p></div>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-violet-100 px-2.5 py-1 text-[10px] font-bold text-violet-800 dark:bg-violet-900/50 dark:text-violet-200">{url ? 'متصل' : loading ? 'جارٍ الاتصال' : 'غير متاح'}</span>
          {url && <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-violet-700 px-3 py-2 text-[11px] font-bold text-white">فتح مستقل <ExternalLink className="h-3.5 w-3.5" /></a>}
        </div>
      </header>
      <div className="grid grid-cols-3 gap-2 border-b border-slate-100 p-3 dark:border-slate-800">
        <div className="rounded-xl bg-slate-50 p-2 text-center dark:bg-slate-800"><div className="text-sm font-black text-slate-900 dark:text-white">{formatYer(summary.totalYerCredited)}</div><div className="text-[10px] text-slate-500">صافي المكافآت ر.ي</div></div>
        <div className="rounded-xl bg-slate-50 p-2 text-center dark:bg-slate-800"><div className="text-sm font-black text-slate-900 dark:text-white">{summary.offersCount}</div><div className="text-[10px] text-slate-500">عروض مكتملة</div></div>
        <div className="rounded-xl bg-slate-50 p-2 text-center dark:bg-slate-800"><div className="text-sm font-black text-slate-900 dark:text-white">{summary.reversedCount}</div><div className="text-[10px] text-slate-500">مسترجعة</div></div>
      </div>
      {loading ? <div className="flex items-center justify-center gap-3 text-sm text-slate-500" style={{ minHeight: height }}><span className="h-7 w-7 animate-spin rounded-full border-4 border-violet-600 border-t-transparent" /> جارٍ تحميل Offerwall.me...</div>
      : error || !url ? <div className="flex min-h-[130px] flex-col items-center justify-center gap-3 p-5 text-center"><p className="text-sm text-slate-600 dark:text-slate-300">{error || 'لم يصل رابط Offerwall.me.'}</p><button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-xl bg-violet-700 px-4 py-2.5 text-xs font-bold text-white"><RefreshCw className="h-4 w-4" /> إعادة المحاولة</button></div>
      : <iframe src={url} title="Offerwall.me — العروض والمكافآت" width="100%" height={height} frameBorder="0" allow="clipboard-write" referrerPolicy="strict-origin-when-cross-origin" loading="lazy" className="block w-full border-0 bg-white" />}
      <div className="flex items-center justify-between gap-2 border-t border-slate-100 p-3 dark:border-slate-800"><span className="flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> المكافآت المؤكدة تُضاف إلى محفظة YER</span><button type="button" onClick={() => { setHistoryOpen((v) => !v); void loadRewards(); }} className="rounded-lg bg-slate-100 px-3 py-2 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">{historyOpen ? 'إخفاء السجل' : 'سجل المكافآت (' + rewards.length + ')'}</button></div>
      {historyOpen && <div className="max-h-72 overflow-auto border-t border-slate-100 dark:border-slate-800">{rewards.length === 0 ? <p className="p-6 text-center text-xs text-slate-500">لا توجد مكافآت مسجلة حتى الآن.</p> : <table className="w-full text-right text-xs"><thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-800"><tr><th className="p-3">العرض</th><th className="p-3">المكافأة</th><th className="p-3">الحالة</th><th className="p-3">التاريخ</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{rewards.map((row) => <tr key={row.id}><td className="p-3">{row.offer_name || 'عرض Offerwall.me'}</td><td className="p-3 font-bold">{formatYer(row.reward_amount)} ر.ي</td><td className="p-3">{row.status === 'credited' ? 'مضاف' : 'مسترجع'}</td><td className="p-3 text-slate-500">{new Date(row.created_at).toLocaleDateString('ar-YE')}</td></tr>)}</tbody></table>}</div>}
    </section>
  );
};
