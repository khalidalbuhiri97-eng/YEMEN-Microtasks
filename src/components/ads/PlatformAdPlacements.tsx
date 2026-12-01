import React from 'react';
import { AdsterraAd } from './AdsterraAd.tsx';

const SMALL_AD_KEY = '83d67dafc6654df7a791643d61002558';
const SMALL_AD_SRC = 'https://bauval.org/22/83d67dafc6654df7a791643d61002558';
const LARGE_AD_KEY = '6e18ad3e7bb40480e41d4d20431b5bb4';
const LARGE_AD_SRC = 'https://bauval.org/22/6e18ad3e7bb40480e41d4d20431b5bb4';

interface PlatformAdProps {
  placementId: string;
  className?: string;
}

export const PlatformSmallAd: React.FC<PlatformAdProps> = ({ placementId, className = '' }) => (
  <AdsterraAd
    placementId={placementId}
    adKey={SMALL_AD_KEY}
    scriptSrc={SMALL_AD_SRC}
    width={320}
    height={50}
    className={className}
  />
);

export const PlatformLargeAd: React.FC<PlatformAdProps> = ({ placementId, className = '' }) => (
  <AdsterraAd
    placementId={placementId}
    adKey={LARGE_AD_KEY}
    scriptSrc={LARGE_AD_SRC}
    width={300}
    height={250}
    className={className}
  />
);
