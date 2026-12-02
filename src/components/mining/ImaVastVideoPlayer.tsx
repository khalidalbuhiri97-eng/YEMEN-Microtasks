import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, PlayCircle, RefreshCw } from 'lucide-react';
import videojs from 'video.js';
import 'videojs-contrib-ads';
import 'videojs-ima';
import 'video.js/dist/video-js.css';
import 'videojs-contrib-ads/dist/videojs-contrib-ads.css';
import 'videojs-ima/dist/videojs.ima.css';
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
let imaSdkPromise: Promise<void> | null = null;

function loadImaSdk(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('مشغل الإعلانات متاح داخل المتصفح فقط.'));
  }
  if (window.google?.ima) return Promise.resolve();

  if (!imaSdkPromise) {
    imaSdkPromise = new Promise((resolve, reject) => {
      let settled = false;
      let script = document.querySelector<HTMLScriptElement>('script[data-yemen-ima-sdk="true"]');
      const timeoutId = window.setTimeout(() => {
        finishWithError(new Error('انتهت مهلة تحميل مكتبة Google IMA. تحقق من الاتصال أو مانع الإعلانات ثم أعد المحاولة.'));
      }, 12000);

      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        if (window.google?.ima) resolve();
        else {
          imaSdkPromise = null;
          reject(new Error('تم تحميل مكتبة IMA لكن واجهة التشغيل غير متاحة.'));
        }
      };
      const finishWithError = (error: Error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        imaSdkPromise = null;
        reject(error);
      };
      const onLoad = () => finish();
      const onError = () => finishWithError(new Error('تعذر تحميل مكتبة إعلانات Google IMA.'));

      if (!script) {
        script = document.createElement('script');
        script.src = IMA_SDK_URL;
        script.async = true;
        script.crossOrigin = 'anonymous';
        script.dataset.yemenImaSdk = 'true';
        document.head.appendChild(script);
      }
      script.addEventListener('load', onLoad, { once: true });
      script.addEventListener('error', onError, { once: true });

      // A script tag may already exist (or have completed loading) before this
      // component attaches its listeners. Do not wait forever for a missed event.
      if (window.google?.ima || script.readyState === 'loaded' || script.readyState === 'complete') {
        finish();
      }
    });
  }

  return imaSdkPromise;
}

// ExoClick VAST endpoints are fetched through the same-origin proxy to avoid
// browser CORS failures on the initial XML request. Other providers keep their
// original ad tag URL and existing integration behavior.
function getImaAdTagUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    const host = parsed.hostname.toLowerCase();
    const isExoClickHost =
      host === 'magsrv.com' || host.endsWith('.magsrv.com') ||
      host === 'exoclick.com' || host.endsWith('.exoclick.com') ||
      host === 'exosrv.com' || host.endsWith('.exosrv.com');
    if (!isExoClickHost || parsed.protocol !== 'https:') return rawUrl;
    return `${window.location.origin}/api/mining-ads/vast-proxy?url=${encodeURIComponent(parsed.toString())}`;
  } catch {
    return rawUrl;
  }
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
  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  const playerRef = useRef<any>(null);
  const requestTimerRef = useRef<number | null>(null);
  const startedRef = useRef(false);
  const sentEventsRef = useRef<Set<VastEventName>>(new Set());
  const callbacksRef = useRef({ onEmitVastEvent, onEnsureTrackingStarted, onCompleteTracking });
  const [sdkReady, setSdkReady] = useState(!vastUrl);
  const [sdkError, setSdkError] = useState<string | null>(null);
  const [status, setStatus] = useState<'ready' | 'loading' | 'playing' | 'complete' | 'fallback' | 'fallback-playing' | 'error'>(
    vastUrl ? 'ready' : 'fallback'
  );
  const [errorMessage, setErrorMessage] = useState('');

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

  const reportPlaybackFailure = (message: string) => {
    clearRequestTimer();
    setErrorMessage(message);
    setStatus(fallbackVideoUrl ? 'fallback' : 'error');
    void emitOnce('vast_error').catch(() => {});
    const activePlayer = playerRef.current;
    if (activePlayer && fallbackVideoUrl) {
      try {
        activePlayer.controls(true);
        activePlayer.src({ src: fallbackVideoUrl, type: 'video/mp4' });
      } catch {
        // Keep the error state visible if the fallback cannot be initialized.
      }
    }
  };

  useEffect(() => {
    let disposed = false;
    let player: any = null;

    const initializePlayer = () => {
      if (disposed || !videoElementRef.current || playerRef.current) return;
      player = videojs(videoElementRef.current, {
        controls: !vastUrl,
        autoplay: false,
        preload: 'metadata',
        responsive: true,
        fluid: true,
        playsinline: true,
        controlBar: {
          pictureInPictureToggle: false,
        },
      });
      playerRef.current = player;

      if (vastUrl) {
        try {
          const imaPlayer = player as any;
          imaPlayer.ima({
            adTagUrl: getImaAdTagUrl(vastUrl),
            locale: 'ar',
            showCountdown: true,
            vastLoadTimeout: 15000,
            numRedirects: 4,
            adsRequest: {
              linearAdSlotWidth: Math.max(1, Math.min(maxWidth, videoElementRef.current.clientWidth || maxWidth)),
              linearAdSlotHeight: Math.max(1, Math.min(maxHeight, videoElementRef.current.clientHeight || maxHeight)),
              nonLinearAdSlotWidth: Math.max(1, maxWidth),
              nonLinearAdSlotHeight: Math.min(150, maxHeight),
            },
          });

          const ima = window.google?.ima;
          if (!ima) throw new Error('Google IMA SDK is not available.');

          // videojs-ima exposes IMA AdEvents through player.ima.addEventListener().
          imaPlayer.ima.addEventListener(ima.AdEvent.Type.IMPRESSION, () => void emitOnce('vast_impression'));
          imaPlayer.ima.addEventListener(ima.AdEvent.Type.STARTED, () => {
            startedRef.current = true;
            clearRequestTimer();
            setStatus('playing');
            void emitOnce('vast_start');
          });
          imaPlayer.ima.addEventListener(ima.AdEvent.Type.FIRST_QUARTILE, () => void emitOnce('vast_firstQuartile'));
          imaPlayer.ima.addEventListener(ima.AdEvent.Type.MIDPOINT, () => void emitOnce('vast_midpoint'));
          imaPlayer.ima.addEventListener(ima.AdEvent.Type.THIRD_QUARTILE, () => void emitOnce('vast_thirdQuartile'));
          imaPlayer.ima.addEventListener(ima.AdEvent.Type.COMPLETE, () => {
            clearRequestTimer();
            void (async () => {
              await emitOnce('vast_complete');
              if (!isPreview) await callbacksRef.current.onCompleteTracking();
              setStatus('complete');
            })().catch((error: any) => {
              setErrorMessage(error?.message || 'تعذر تأكيد إكمال مشاهدة الإعلان.');
              setStatus('error');
            });
          });
          imaPlayer.ima.addEventListener(ima.AdEvent.Type.CLICK, () => void emitOnce('vast_clickThrough'));

          player.on('ads-ad-started', () => {
            startedRef.current = true;
            clearRequestTimer();
            setStatus('playing');
          });
          player.on('adslog', (event: any) => {
            const adError = event?.data?.AdError;
            if (adError) {
              const message = adError?.getMessage?.() || adError?.message || 'لم تتمكن شبكة الإعلان من توفير فيديو قابل للتشغيل.';
              reportPlaybackFailure(String(message));
            }
          });
        } catch (error: any) {
          setSdkError(error?.message || 'تعذر تهيئة إضافة Video.js للإعلانات.');
        }
      } else if (fallbackVideoUrl) {
        player.src({ src: fallbackVideoUrl, type: 'video/mp4' });
        player.controls(true);
      }
    };

    if (vastUrl) {
      loadImaSdk()
        .then(() => {
          if (disposed) return;
          initializePlayer();
          setSdkReady(true);
        })
        .catch((error: any) => {
          if (!disposed) {
            setSdkError(error?.message || 'تعذر تحميل مكتبة تشغيل الإعلانات.');
            setStatus(fallbackVideoUrl ? 'fallback' : 'error');
            // Keep the non-rewarded MP4 fallback playable even if the IMA SDK is blocked.
            if (fallbackVideoUrl && !playerRef.current && videoElementRef.current) {
              const fallbackPlayer = videojs(videoElementRef.current, {
                controls: true,
                autoplay: false,
                preload: 'metadata',
                responsive: true,
                fluid: true,
                playsinline: true,
              });
              playerRef.current = fallbackPlayer;
              fallbackPlayer.src({ src: fallbackVideoUrl, type: 'video/mp4' });
            }
          }
        });
    } else {
      initializePlayer();
      setSdkReady(true);
    }

    return () => {
      disposed = true;
      clearRequestTimer();
      if (playerRef.current) {
        try {
          playerRef.current.dispose();
        } catch {
          // Ignore teardown errors during navigation.
        }
        playerRef.current = null;
      }
    };
  }, [vastUrl, fallbackVideoUrl, maxHeight, maxWidth, isPreview]);

  const startAd = async () => {
    const player = playerRef.current;
    if (!player || !vastUrl || !sdkReady || status === 'loading' || status === 'playing') return;

    setStatus('loading');
    setErrorMessage('');
    startedRef.current = false;
    sentEventsRef.current = new Set();

    try {
      // Video.js IMA requires this call to occur directly in the user's tap on mobile.
      player.ima.initializeAdDisplayContainer();
    } catch (error: any) {
      const message = error?.message || 'تعذر تهيئة مساحة عرض الإعلان على هذا الجهاز.';
      setErrorMessage(message);
      setStatus(fallbackVideoUrl ? 'fallback' : 'error');
      if (!fallbackVideoUrl) void emitOnce('vast_error').catch(() => {});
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
      // The IMA plugin was initialized with this adTagUrl when the player
      // was created. Do not call setContentWithAdTag(null, ... ) here: that
      // resets the plugin's internal ad state on some videojs-ima versions,
      // leaving requestAds backed by a null AdsLoader.
      const imaApi = player.ima;
      if (!imaApi || typeof imaApi.requestAds !== 'function') {
        throw new Error('تعذر تهيئة محمّل إعلانات IMA. أعد تحميل الصفحة ثم حاول مجدداً.');
      }
      imaApi.requestAds();
      requestTimerRef.current = window.setTimeout(() => {
        if (!startedRef.current) {
          reportPlaybackFailure('لم يصل إعلان من الشبكة خلال المهلة المحددة.');
        }
      }, 20000);
    } catch (error: any) {
      reportPlaybackFailure(error?.message || 'تعذر إرسال طلب الإعلان إلى الشبكة.');
    }
  };

  const playFallback = async () => {
    const player = playerRef.current;
    if (!player || !fallbackVideoUrl) return;
    clearRequestTimer();
    setStatus('fallback-playing');
    player.controls(true);
    player.src({ src: fallbackVideoUrl, type: 'video/mp4' });
    try {
      await player.play();
    } catch {
      // The Video.js controls remain available if autoplay is blocked.
    }
  };

  return (
    <div className="rounded-xl bg-[#080B10] border border-white/10 overflow-hidden">
      <div
        className="relative w-full bg-black"
        style={{ maxWidth: `${maxWidth}px`, height: `${Math.max(200, Math.min(maxHeight, 480))}px` }}
      >
        <video
          ref={videoElementRef}
          className="video-js vjs-default-skin vjs-big-play-centered w-full h-full"
          playsInline
          preload="metadata"
        />
        {vastUrl && status !== 'playing' && status !== 'complete' && status !== 'fallback-playing' && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/70 p-4 text-center">
            {status === 'loading' ? (
              <>
                <Loader2 className="w-8 h-8 animate-spin text-amber-400" />
                <span className="text-xs font-bold text-white">جارٍ طلب إعلان فيديو من الشبكة...</span>
              </>
            ) : (
              <>
                <PlayCircle className="w-12 h-12 text-amber-400" />
                <button
                  type="button"
                  aria-label="تشغيل إعلان ExoClick داخل مشغل الفيديو"
                  disabled={!sdkReady || Boolean(sdkError)}
                  onClick={() => void startAd()}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-amber-500 to-yellow-400 px-6 py-3 text-sm font-black text-[#0B0E14] shadow-lg shadow-amber-500/20 transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <PlayCircle className="h-5 w-5" />
                  {status === 'fallback' ? 'إعادة طلب الإعلان' : '▶ تشغيل الإعلان'}
                </button>
                {sdkError && <span className="text-xs text-rose-300">{sdkError}</span>}
                {(status === 'error' || status === 'fallback') && errorMessage && (
                  <span className="text-xs text-rose-300">{errorMessage}</span>
                )}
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
          <div className="absolute inset-x-0 bottom-0 z-40 bg-black/70 px-3 py-2 text-center text-xs font-bold text-emerald-300">
            اكتملت مشاهدة الإعلان
          </div>
        )}
        {status === 'error' && !fallbackVideoUrl && (
          <div className="absolute inset-0 z-40 flex items-center justify-center gap-2 bg-black/80 p-4 text-center text-xs text-rose-300">
            <AlertTriangle className="h-4 w-4" />
            {errorMessage || 'لا يتوفر إعلان فيديو حالياً.'}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-[#0E131D] px-3 py-2">
        <span className="truncate text-[11px] text-gray-400">{template.sourceName || 'إعلان فيديو VAST'}</span>
        <span className="text-[10px] text-gray-500" dir="ltr">Video.js · IMA · VAST</span>
      </div>
    </div>
  );
};

export default ImaVastVideoPlayer;
