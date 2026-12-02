import React, { useEffect, useRef, useState } from 'react';
import videojs from 'video.js';
import 'videojs-contrib-ads';
import 'videojs-ima';
import 'video.js/dist/video-js.css';
import 'videojs-contrib-ads/dist/videojs-contrib-ads.css';
import 'videojs-ima/dist/videojs.ima.css';
import { Loader2 } from 'lucide-react';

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
const loadSdk = () => {
  if (window.google?.ima) return Promise.resolve();
  if (!sdkPromise) sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SDK;
    script.async = true;
    script.onload = () => window.google?.ima ? resolve() : reject(new Error('تعذر تهيئة مشغل VAST.'));
    script.onerror = () => { sdkPromise = null; reject(new Error('تعذر تحميل مشغل VAST.')); };
    document.head.appendChild(script);
  });
  return sdkPromise;
};

export default function TaskaRewardedVideoPlayer({ adUrl, adCode, title, onStarted, onCompleted, onError }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerRef = useRef<any>(null);
  const callbacks = useRef({ onStarted, onCompleted, onError });
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  callbacks.current = { onStarted, onCompleted, onError };

  const directVideo = Boolean(adUrl && /\.(mp4|webm|m3u8)(\?|$)/i.test(adUrl));

  useEffect(() => {
    let disposed = false;
    const initializeAndPlay = async () => {
      if (!videoRef.current) return;
      if (!adUrl) throw new Error('رابط الفيديو غير متوفر لهذه المهمة.');
      if (!directVideo) await loadSdk();
      if (disposed || !videoRef.current) return;

      const player = videojs(videoRef.current, {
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
        player.src({
          src: adUrl,
          type: adUrl.includes('.m3u8')
            ? 'application/x-mpegURL'
            : adUrl.includes('.webm') ? 'video/webm' : 'video/mp4'
        });
        player.on('play', () => callbacks.current.onStarted?.());
        player.one('ended', () => {
          setDone(true);
          callbacks.current.onCompleted();
        });
      } else {
        player.ima({
          adTagUrl: adUrl,
          locale: 'ar',
          showCountdown: true,
          vastLoadTimeout: 15000,
          numRedirects: 4
        });
        // Start muted so mobile browsers that block audible autoplay can still
        // begin the ad automatically after the user presses "ابدأ التعدين".
        player.ima.setAdWillAutoPlay?.(true);
        player.ima.setAdWillPlayMuted?.(true);
        player.ima.addEventListener(window.google.ima.AdEvent.Type.STARTED, () => callbacks.current.onStarted?.());
        player.ima.addEventListener(window.google.ima.AdEvent.Type.COMPLETE, () => {
          setDone(true);
          callbacks.current.onCompleted();
        });
        player.on('adslog', (event: any) => {
          const adError = event?.data?.AdError;
          if (adError) {
            const message = adError.getMessage?.() || 'تعذر تشغيل إعلان الفيديو حالياً.';
            setError(message);
            callbacks.current.onError?.(message);
          }
        });
      }

      setReady(true);
      if (disposed) return;
      try {
        player.muted(true);
        if (!directVideo) {
          player.ima.initializeAdDisplayContainer();
          player.ima.requestAds();
        }
        await Promise.resolve(player.play());
      } catch (playError: any) {
        if (disposed) return;
        const message = playError?.message || 'منع المتصفح التشغيل التلقائي للفيديو. أعد المحاولة بالضغط على «ابدأ التعدين».';
        setError(message);
        callbacks.current.onError?.(message);
      } finally {
        if (!disposed) setLoading(false);
      }
    };

    setReady(false);
    setLoading(true);
    setError('');
    setDone(false);
    initializeAndPlay().catch((e: any) => {
      if (disposed) return;
      const message = e?.message || 'تعذر تجهيز مشغل الفيديو.';
      setError(message);
      setLoading(false);
      callbacks.current.onError?.(message);
    });

    return () => {
      disposed = true;
      if (playerRef.current) {
        try { playerRef.current.dispose(); } catch {}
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
            <p className="text-xs text-gray-200">{ready ? 'جارٍ بدء تشغيل الإعلان تلقائياً...' : 'جارٍ تجهيز وتشغيل الإعلان...'}</p>
          </div>
        )}
        {error && !done && (
          <div className="absolute inset-x-0 bottom-0 z-20 bg-black/85 p-3 text-center text-xs text-rose-300">
            {error}
          </div>
        )}
        {done && <div className="bg-emerald-950 p-2 text-center text-xs font-bold text-emerald-300">اكتملت مشاهدة الفيديو</div>}
      </div>
      {adCode && <p className="px-3 py-2 text-[10px] text-gray-400">تم تجاهل كود الإعلان المضمّن لهذه المهمة لتشغيل الفيديو عبر المشغل الآمن.</p>}
      <p className="px-3 py-2 text-[10px] text-gray-500">{title}</p>
    </div>
  );
}
