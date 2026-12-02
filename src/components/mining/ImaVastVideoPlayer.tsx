import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, PlayCircle, RefreshCw } from 'lucide-react';
import type { MiningAdTemplate } from '../../types/index.ts';

type VastEventName =
  | 'vast_impression'
  | 'vast_start'
  | 'vast_firstQuartile'
  | 'vast_midpoint'
  | 'vast_thirdQuartile'
  | 'vast_complete'
  | 'vast_clickThrough'
  | 'vast_error';

interface ImaVastVideoPlayerProps {
  template: MiningAdTemplate;
  vastUrl: string | null;
  fallbackVideoUrl: string | null;
  maxHeight: number;
  maxWidth: number;
  isPreview: boolean;
  onEmitVastEvent: (eventName: VastEventName, meta?: Record<string, any>) => Promise<void>;
  onEnsureTrackingStarted: () => Promise<boolean>;
  onCompleteTracking: () => Promise<void>;
}

declare global {
  interface Window {
    google?: any;
  }
}

const IMA_SDK_URL = 'https://imasdk.googleapis.com/js/sdkloader/ima3.js';
let imaSdkPromise: Promise<any> | null = null;

function loadImaSdk(): Promise<any> {
  if (typeof window === 'undefined') return Promise.reject(new Error('مشغل الإعلانات متاح داخل المتصفح فقط.'));
  if (window.google?.ima) return Promise.resolve(window.google);

  if (!imaSdkPromise) {
    imaSdkPromise = new Promise((resolve, reject) => {
      let script = document.querySelector<HTMLScriptElement>('script[data-yemen-ima-sdk="true"]');
      const onLoad = () => {
        if (window.google?.ima) resolve(window.google);
        else reject(new Error('تم تحميل مكتبة IMA لكن واجهة التشغيل غير متاحة.'));
      };
      const onError = () => {
        imaSdkPromise = null;
        reject(new Error('تعذر تحميل مكتبة تشغيل الإعلانات من Google IMA.'));
      };

      if (!script) {
        script = document.createElement('script');
        script.src = IMA_SDK_URL;
        script.async = true;
        script.crossOrigin = 'anonymous';
        script.dataset.yemenImaSdk = 'true';
        script.addEventListener('load', onLoad, { once: true });
        script.addEventListener('error', onError, { once: true });
        document.head.appendChild(script);
      } else if (window.google?.ima) {
        resolve(window.google);
      } else {
        script.addEventListener('load', onLoad, { once: true });
        script.addEventListener('error', onError, { once: true });
      }
    });
  }

  return imaSdkPromise;
}

export const ImaVastVideoPlayer: React.FC<ImaVastVideoPlayerProps> = ({
  template,
  vastUrl,
  fallbackVideoUrl,
  maxHeight,
  maxWidth,
  isPreview,
  onEmitVastEvent,
  onEnsureTrackingStarted,
  onCompleteTracking,
}) => {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const adContainerRef = useRef<HTMLDivElement | null>(null);
  const displayContainerRef = useRef<any>(null);
  const adsLoaderRef = useRef<any>(null);
  const adsManagerRef = useRef<any>(null);
  const requestTimerRef = useRef<number | null>(null);
  const startedRef = useRef(false);
  const displayInitializedRef = useRef(false);
  const sentEventsRef = useRef<Set<string>>(new Set());
  const callbacksRef = useRef({ onEmitVastEvent, onEnsureTrackingStarted, onCompleteTracking });
  const [sdkReady, setSdkReady] = useState(false);
  const [sdkError, setSdkError] = useState<string | null>(null);
  const [status, setStatus] = useState<'ready' | 'loading' | 'playing' | 'complete' | 'fallback' | 'error'>('ready');
  const [errorMessage, setErrorMessage] = useState('');
  const [fallbackVisible, setFallbackVisible] = useState(false);

  callbacksRef.current = { onEmitVastEvent, onEnsureTrackingStarted, onCompleteTracking };

  const clearRequestTimer = () => {
    if (requestTimerRef.current !== null) {
      window.clearTimeout(requestTimerRef.current);
      requestTimerRef.current = null;
    }
  };

  const emitOnce = async (eventName: VastEventName) => {
    if (isPreview || sentEventsRef.current.has(eventName)) return;
    sentEventsRef.current.add(eventName);
    await callbacksRef.current.onEmitVastEvent(eventName);
  };

  useEffect(() => {
    let disposed = false;
    let loader: any = null;
    let displayContainer: any = null;
    let manager: any = null;

    const failPlayback = (message: string) => {
      if (disposed) return;
      clearRequestTimer();
      setErrorMessage(message);
      setStatus(fallbackVideoUrl ? 'fallback' : 'error');
      setFallbackVisible(Boolean(fallbackVideoUrl));
      emitOnce('vast_error');
      try {
        manager?.destroy();
      } catch {
        // The SDK may already have disposed the manager after an ad error.
      }
      manager = null;
      adsManagerRef.current = null;
    };

    const onLoaderError = (event: any) => {
      const detail = event?.getError?.()?.getMessage?.() || 'لم يرجع خادم الإعلان مادة فيديو قابلة للتشغيل.';
      failPlayback(String(detail));
    };

    const onManagerLoaded = (event: any) => {
      if (disposed || !videoRef.current) return;
      clearRequestTimer();
      try {
        const settings = new window.google.ima.AdsRenderingSettings();
        settings.restoreCustomPlaybackStateOnAdBreakComplete = true;
        manager = event.getAdsManager(videoRef.current, settings);
        adsManagerRef.current = manager;

        const ima = window.google.ima;
        manager.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, (adError: any) => {
          const detail = adError?.getError?.()?.getMessage?.() || 'حدث خطأ أثناء تشغيل الإعلان.';
          failPlayback(String(detail));
        });
        manager.addEventListener(ima.AdEvent.Type.IMPRESSION, () => emitOnce('vast_impression'));
        manager.addEventListener(ima.AdEvent.Type.STARTED, () => {
          startedRef.current = true;
          setStatus('playing');
          emitOnce('vast_start');
        });
        manager.addEventListener(ima.AdEvent.Type.FIRST_QUARTILE, () => emitOnce('vast_firstQuartile'));
        manager.addEventListener(ima.AdEvent.Type.MIDPOINT, () => emitOnce('vast_midpoint'));
        manager.addEventListener(ima.AdEvent.Type.THIRD_QUARTILE, () => emitOnce('vast_thirdQuartile'));
        manager.addEventListener(ima.AdEvent.Type.COMPLETE, () => {
          void (async () => {
            await emitOnce('vast_complete');
            if (!isPreview) await callbacksRef.current.onCompleteTracking();
            setStatus('complete');
          })();
        });
        manager.addEventListener(ima.AdEvent.Type.CLICK, () => emitOnce('vast_clickThrough'));
        manager.addEventListener(ima.AdEvent.Type.ALL_ADS_COMPLETED, () => {
          if (startedRef.current) setStatus('complete');
        });

        const width = Math.max(1, Math.min(maxWidth, frameRef.current?.clientWidth || maxWidth));
        const height = Math.max(1, Math.min(maxHeight, frameRef.current?.clientHeight || maxHeight));
        manager.init(width, height, ima.ViewMode.NORMAL);
        manager.start();
      } catch (error: any) {
        failPlayback(error?.message || 'تعذر بدء مدير تشغيل الإعلان.');
      }
    };

    if (!vastUrl) {
      setSdkReady(true);
      return () => {
        disposed = true;
      };
    }

    loadImaSdk()
      .then((google) => {
        if (disposed || !adContainerRef.current || !videoRef.current) return;
        const ima = google.ima;
        displayContainer = new ima.AdDisplayContainer(adContainerRef.current, videoRef.current);
        loader = new ima.AdsLoader(displayContainer);
        displayContainerRef.current = displayContainer;
        adsLoaderRef.current = loader;
        displayInitializedRef.current = false;
        loader.addEventListener(ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, onManagerLoaded);
        loader.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, onLoaderError);
        setSdkReady(true);
      })
      .catch((error: any) => {
        if (!disposed) setSdkError(error?.message || 'تعذر تهيئة مشغل الإعلانات.');
      });

    return () => {
      disposed = true;
      clearRequestTimer();
      try {
        manager?.destroy();
        loader?.destroy();
        displayContainer?.destroy();
      } catch {
        // Ignore SDK teardown errors during route changes.
      }
      adsManagerRef.current = null;
      adsLoaderRef.current = null;
      displayContainerRef.current = null;
      displayInitializedRef.current = false;
    };
  }, [vastUrl, fallbackVideoUrl, maxHeight, maxWidth, isPreview]);

  const startAd = async () => {
    if (!vastUrl || !sdkReady || !displayContainerRef.current || !adsLoaderRef.current) return;
    if (status === 'loading' || status === 'playing') return;

    setStatus('loading');
    setErrorMessage('');
    setFallbackVisible(false);
    startedRef.current = false;
    sentEventsRef.current = new Set();

    // IMA requires initialize() to run directly from the user's tap on mobile.
    // Do this before awaiting the server-side tracking request.
    try {
      if (!displayInitializedRef.current) {
        displayContainerRef.current.initialize();
        displayInitializedRef.current = true;
      }
    } catch (error: any) {
      setErrorMessage(error?.message || 'تعذر تهيئة مساحة عرض الإعلان.');
      setStatus(fallbackVideoUrl ? 'fallback' : 'error');
      setFallbackVisible(Boolean(fallbackVideoUrl));
      return;
    }

    if (!isPreview) {
      const ready = await callbacksRef.current.onEnsureTrackingStarted();
      if (!ready) {
        setStatus('error');
        setErrorMessage('تعذر بدء جلسة التحقق. أعد المحاولة بعد تسجيل الدخول.');
        return;
      }
    }

    try {
      const ima = window.google.ima;
      const request = new ima.AdsRequest();
      request.adTagUrl = vastUrl;
      request.linearAdSlotWidth = Math.max(1, frameRef.current?.clientWidth || maxWidth);
      request.linearAdSlotHeight = Math.max(1, frameRef.current?.clientHeight || maxHeight);
      request.nonLinearAdSlotWidth = request.linearAdSlotWidth;
      request.nonLinearAdSlotHeight = Math.min(150, request.linearAdSlotHeight);
      if (typeof request.setAdWillPlayMuted === 'function') request.setAdWillPlayMuted(true);
      adsLoaderRef.current.requestAds(request);

      requestTimerRef.current = window.setTimeout(() => {
        if (!startedRef.current) {
          setErrorMessage('لم يصل إعلان من الشبكة خلال المهلة المحددة.');
          setStatus(fallbackVideoUrl ? 'fallback' : 'error');
          setFallbackVisible(Boolean(fallbackVideoUrl));
          emitOnce('vast_error');
        }
      }, 20000);
    } catch (error: any) {
      setErrorMessage(error?.message || 'تعذر إرسال طلب الإعلان إلى الشبكة.');
      setStatus(fallbackVideoUrl ? 'fallback' : 'error');
      setFallbackVisible(Boolean(fallbackVideoUrl));
      emitOnce('vast_error');
    }
  };

  const playFallback = async () => {
    if (!videoRef.current || !fallbackVideoUrl) return;
    setFallbackVisible(true);
    setStatus('fallback');
    videoRef.current.src = fallbackVideoUrl;
    try {
      await videoRef.current.play();
    } catch {
      // Native controls remain available if autoplay is blocked.
    }
  };

  const directVideoOnly = !vastUrl && Boolean(fallbackVideoUrl);

  return (
    <div className="rounded-xl bg-[#080B10] border border-white/10 overflow-hidden">
      <div
        ref={frameRef}
        className="relative w-full bg-black"
        style={{ maxWidth: `${maxWidth}px`, height: `${Math.max(200, Math.min(maxHeight, 480))}px` }}
      >
        <video
          ref={videoRef}
          playsInline
          preload="metadata"
          controls={fallbackVisible || directVideoOnly}
          className="absolute inset-0 w-full h-full object-contain bg-black"
          src={fallbackVisible || directVideoOnly ? fallbackVideoUrl || undefined : undefined}
        />
        <div
          ref={adContainerRef}
          className={`absolute inset-0 z-10 ${fallbackVisible || directVideoOnly ? 'hidden' : ''}`}
        />
        {!directVideoOnly && status !== 'playing' && status !== 'complete' && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/55 p-4 text-center">
            {status === 'loading' ? (
              <>
                <Loader2 className="w-8 h-8 animate-spin text-amber-400" />
                <span className="text-xs font-bold text-white">جارٍ طلب إعلان فيديو حقيقي من الشبكة...</span>
              </>
            ) : (
              <>
                <PlayCircle className="w-12 h-12 text-amber-400" />
                <button
                  type="button"
                  disabled={!sdkReady || Boolean(sdkError)}
                  onClick={() => void startAd()}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-3 text-sm font-black text-[#0B0E14] disabled:opacity-50"
                >
                  <PlayCircle className="w-4 h-4" />
                  {status === 'fallback' ? 'إعادة طلب إعلان من الشبكة' : 'تشغيل الإعلان'}
                </button>
                {sdkError && <span className="text-xs text-rose-300">{sdkError}</span>}
                {(status === 'error' || status === 'fallback') && errorMessage && <span className="text-xs text-rose-300">{errorMessage}</span>}
                {status === 'fallback' && fallbackVideoUrl && (
                  <button
                    type="button"
                    onClick={() => void playFallback()}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/20 px-3 py-2 text-[11px] font-bold text-gray-200"
                  >
                    <RefreshCw className="w-3 h-3" />
                    تشغيل الفيديو الاحتياطي (لا يحتسب كمشاهدة VAST)
                  </button>
                )}
              </>
            )}
          </div>
        )}
        {status === 'complete' && (
          <div className="absolute inset-x-0 bottom-0 z-20 bg-black/70 px-3 py-2 text-center text-xs font-bold text-emerald-300">
            اكتملت مشاهدة الإعلان
          </div>
        )}
        {status === 'fallback' && !fallbackVideoUrl && (
          <div className="absolute inset-0 z-20 flex items-center justify-center gap-2 bg-black/80 p-4 text-center text-xs text-rose-300">
            <AlertTriangle className="h-4 w-4" />
            {errorMessage || 'لا يتوفر إعلان فيديو حالياً.'}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-[#0E131D] px-3 py-2">
        <span className="truncate text-[11px] text-gray-400">{template.sourceName || 'إعلان فيديو VAST'}</span>
        <span className="text-[10px] text-gray-500" dir="ltr">Google IMA · VAST</span>
      </div>
    </div>
  );
};

export default ImaVastVideoPlayer;
