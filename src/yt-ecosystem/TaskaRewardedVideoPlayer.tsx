import React, { useEffect, useRef, useState } from 'react';
import videojs from 'video.js';
import 'videojs-contrib-ads';
import 'videojs-ima';
import 'video.js/dist/video-js.css';
import 'videojs-contrib-ads/dist/videojs-contrib-ads.css';
import 'videojs-ima/dist/videojs.ima.css';
import { Loader2 } from 'lucide-react';

declare global {
  interface Window {
    google?: any;
  }
}

type Props = {
  adUrl: string | null;
  adCode: string | null;
  title: string;
  onStarted?: () => void;
  onCompleted: () => void;
  onError?: (message: string) => void;
};

const SDK = 'https://imasdk.googleapis.com/js/sdkloader/ima3.js';
let sdkPromise: Promise<void> | null = null;

/**
 * Reuse the page's existing IMA script. Loading ima3.js twice can leave the
 * Video.js IMA plugin and the global IMA SDK in different initialization states.
 */
const loadSdk = (): Promise<void> => {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('مشغل الإعلانات متاح داخل المتصفح فقط.'));
  }
  if (window.google?.ima) return Promise.resolve();
  if (sdkPromise) return sdkPromise;

  sdkPromise = new Promise((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>('script[src*="ima3.js"]');
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      finishWithError(new Error('انتهت مهلة تحميل مكتبة Google IMA. تحقق من الاتصال أو مانع الإعلانات ثم أعد المحاولة.'));
    }, 15000);

    const finish = () => {
      if (settled) return;
      if (window.google?.ima) {
        settled = true;
        window.clearTimeout(timeoutId);
        resolve();
      } else {
        finishWithError(new Error('تم تحميل ملف IMA لكن واجهة Google IMA غير متاحة.'));
      }
    };

    const finishWithError = (error: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      sdkPromise = null;
      reject(error);
    };

    if (!script) {
      script = document.createElement('script');
      script.src = SDK;
      script.async = true;
      script.dataset.yemenImaSdk = 'true';
      document.head.appendChild(script);
    }

    script.addEventListener('load', finish, { once: true });
    script.addEventListener('error', () => {
      finishWithError(new Error('تعذر تحميل مكتبة إعلانات Google IMA.'));
    }, { once: true });

    // The script may have completed before this component attached listeners.
    if (window.google?.ima) finish();
    else if (script.dataset.loaded === 'true') finish();
  });

  return sdkPromise;
};

export default function TaskaRewardedVideoPlayer({
  adUrl,
  adCode,
  title,
  onStarted,
  onCompleted,
  onError
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerRef = useRef<any>(null);
  const callbacks = useRef({ onStarted, onCompleted, onError });
  const completedRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  callbacks.current = { onStarted, onCompleted, onError };
  const directVideo = Boolean(adUrl && /\.(mp4|webm|m3u8)(\?|$)/i.test(adUrl));

  useEffect(() => {
    let disposed = false;
    let player: any = null;

    const reportError = (message: string) => {
      if (disposed) return;
      setError(message);
      setLoading(false);
      callbacks.current.onError?.(message);
    };

    const initializeAndPlay = async () => {
      if (!videoRef.current) return;
      if (!adUrl) throw new Error('رابط الفيديو غير متوفر لهذه المهمة.');
      if (!directVideo) await loadSdk();
      if (disposed || !videoRef.current) return;

      player = videojs(videoRef.current, {
        controls: true,
        autoplay: false,
        muted: true,
        preload: 'auto',
        responsive: true,
        fluid: true,
        playsinline: true,
        controlBar: { pictureInPictureToggle: false }
      });
      playerRef.current = player;

      if (directVideo) {
        const sourceType = adUrl!.includes('.m3u8')
          ? 'application/x-mpegURL'
          : adUrl!.includes('.webm') ? 'video/webm' : 'video/mp4';
        player.src({ src: adUrl, type: sourceType });
        player.on('play', () => callbacks.current.onStarted?.());
        player.one('ended', () => {
          if (completedRef.current) return;
          completedRef.current = true;
          setDone(true);
          callbacks.current.onCompleted();
        });
      } else {
        // onDemand is essential here: IMA's default onLoad mode requests ads
        // as soon as the player is ready. This component must initialize the
        // AdDisplayContainer first, then request the ad exactly once.
        const initializeIma = player.ima;
        if (typeof initializeIma !== 'function') {
          throw new Error('إضافة Video.js IMA غير محمّلة. أعد تحميل الصفحة وحاول مجدداً.');
        }

        // Listen for the actual AdsLoader instance before initializing IMA.
        // player.ready() only means Video.js is ready; it does NOT guarantee
        // videojs-ima has created its internal AdsLoader. Calling requestAds()
        // before the ads-loader event causes the null.requestAds runtime error.
        let adRequestStarted = false;
        player.one('ads-loader', () => {
          if (disposed || adRequestStarted) return;
          adRequestStarted = true;
          try {
            const imaApi = player?.ima;
            if (!imaApi || typeof imaApi.requestAds !== 'function') {
              throw new Error('لم يكتمل تجهيز محمّل إعلانات IMA. أعد المحاولة.');
            }
            // The component is mounted as a direct result of the user's
            // "ابدأ التعدين" action; initialize the display container once.
            imaApi.initializeAdDisplayContainer();
            imaApi.requestAds();
          } catch (requestError: any) {
            reportError(requestError?.message || 'تعذر طلب إعلان الفيديو.');
          }
        });

        initializeIma.call(player, {
          adTagUrl: adUrl,
          locale: 'ar',
          showCountdown: true,
          vastLoadTimeout: 15000,
          numRedirects: 4,
          adsRenderingSettings: {
            restoreCustomPlaybackStateOnAdBreakComplete: true
          }
        });

        // Use the documented Video.js IMA lifecycle events. The plugin emits
        // ads-manager only after the AdsManager has been created.
        player.on('ads-manager', () => {
          if (disposed) return;
          const ima = window.google?.ima;
          const imaApi = player?.ima;
          if (!ima || !imaApi) return;
          imaApi.addEventListener(ima.AdEvent.Type.STARTED, () => {
            if (!disposed) callbacks.current.onStarted?.();
          });
          imaApi.addEventListener(ima.AdEvent.Type.COMPLETE, () => {
            if (disposed || completedRef.current) return;
            completedRef.current = true;
            setDone(true);
            callbacks.current.onCompleted();
          });
        });

        player.on('adslog', (event: any) => {
          const adError = event?.data?.AdError;
          if (adError) {
            reportError(adError.getMessage?.() || 'تعذر تشغيل إعلان الفيديو حالياً.');
          }
        });
      }

      setReady(true);
      player.muted(true);

      // For VAST, ad loading is requested only from the "ads-loader" event
      // above, after the plugin has created its internal AdsLoader.

      if (disposed) return;
      try {
        await Promise.resolve(player.play());
      } catch (playError: any) {
        if (disposed) return;
        reportError(playError?.message || 'منع المتصفح تشغيل الإعلان تلقائياً. اضغط «ابدأ التعدين» مرة أخرى.');
        return;
      }

      if (!disposed) setLoading(false);
    };

    completedRef.current = false;
    setReady(false);
    setLoading(true);
    setError('');
    setDone(false);

    initializeAndPlay().catch((e: any) => {
      if (disposed) return;
      reportError(e?.message || 'تعذر تجهيز مشغل الفيديو.');
    });

    return () => {
      disposed = true;
      if (playerRef.current) {
        try {
          playerRef.current.dispose();
        } catch {
          // Ignore teardown errors during navigation/unmount.
        }
        playerRef.current = null;
      }
    };
  }, [adUrl, directVideo]);

  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-amber-500/25 bg-black">
      <div className="relative min-h-[190px] bg-black">
        <video ref={videoRef} className="video-js vjs-default-skin w-full" playsInline muted preload="auto" />
        {loading && !done && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-black/75 p-4 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
            <p className="text-xs text-gray-200">
              {ready ? 'جارٍ بدء تشغيل الإعلان تلقائياً...' : 'جارٍ تجهيز وتشغيل الإعلان...'}
            </p>
          </div>
        )}
        {error && !done && (
          <div className="absolute inset-x-0 bottom-0 z-20 bg-black/85 p-3 text-center text-xs text-rose-300">
            {error}
          </div>
        )}
        {done && (
          <div className="bg-emerald-950 p-2 text-center text-xs font-bold text-emerald-300">
            اكتملت مشاهدة الفيديو
          </div>
        )}
      </div>
      {adCode && (
        <p className="px-3 py-2 text-[10px] text-gray-400">
          تم تجاهل كود الإعلان المضمّن لهذه المهمة لتشغيل الفيديو عبر المشغل الآمن.
        </p>
      )}
      <p className="px-3 py-2 text-[10px] text-gray-500">{title}</p>
    </div>
  );
}
