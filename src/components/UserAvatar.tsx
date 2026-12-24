import React, { useEffect, useState } from 'react';

/**
 * Curated local portraits for verified doctors and primary demo clients,
 * matching the warm sand (#F4EFE6) Etamman design palette.
 * Other users gracefully receive warm tonal monogram circles with zero broken images.
 */
const EXACT_AVATAR_MAP: Record<string, string> = {
  // Verified doctors
  LZTcwu8mg9f5pWl1U0sqxHHmRdt1: '/avatars/doctor-tarek.jpg', // Dr. Tarek Asaad
  rX5Y2zlncqaATYF30XDsT0lqjeh1: '/avatars/doctor-karim.jpg', // Dr. Karim Mansour (Demo)
  // Primary demo client
  L7YwcuQHiwTM3zsHrFZdtkm9zHA2: '/avatars/client-salma.jpg', // Salma Ahmed (Demo)
};

const PREFIX_AVATAR_MAP: Array<[prefix: string, url: string]> = [
  ['demo_karim_', '/avatars/client-karim.jpg'],
  ['demo_mariam_', '/avatars/client-mariam.jpg'],
  ['demo_youssef_', '/avatars/client-youssef.jpg'],
];

export function resolveAvatarUrl(uid?: string, explicitUrl?: string | null): string | undefined {
  if (explicitUrl && explicitUrl.trim()) return explicitUrl.trim();
  if (!uid) return undefined;
  const exact = EXACT_AVATAR_MAP[uid];
  if (exact) return exact;
  for (const [prefix, url] of PREFIX_AVATAR_MAP) {
    if (uid.startsWith(prefix)) return url;
  }
  return undefined;
}

const FALLBACK_TONES = [
  { bg: 'var(--primary-soft)', text: 'var(--primary)' },
  { bg: 'var(--warm-soft)', text: 'var(--warm)' },
  { bg: 'var(--sage-soft)', text: 'var(--sage)' },
  { bg: 'var(--sand-card)', text: 'var(--ink)' },
  { bg: 'var(--lavender-soft)', text: 'var(--lavender)' },
];

function getInitials(name?: string): string {
  if (!name) return '؟';
  const cleaned = name
    .replace(/^(د\.|Dr\.|dr\.)\s*/i, '')
    .replace(/\([^)]*\)/g, '')
    .trim();
  if (!cleaned) return 'E';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return parts[0].slice(0, 2).toUpperCase();
}

function getToneIndex(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash % FALLBACK_TONES.length;
}

export type UserAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<UserAvatarSize, { box: string; text: string }> = {
  xs: { box: 'w-7 h-7', text: 'text-[10px]' },
  sm: { box: 'w-9 h-9', text: 'text-xs' },
  md: { box: 'w-11 h-11', text: 'text-sm' },
  lg: { box: 'w-14 h-14', text: 'text-base' },
  xl: { box: 'w-16 h-16', text: 'text-lg' },
};

export interface UserAvatarProps {
  uid?: string;
  name?: string;
  photoUrl?: string | null;
  size?: UserAvatarSize;
  /** Subtle warm coral or deep-teal protective ring inspired by the Etamman care circle. */
  ring?: 'none' | 'subtle' | 'primary' | 'coral' | 'sage';
  className?: string;
}

export function UserAvatar({
  uid,
  name = '',
  photoUrl,
  size = 'md',
  ring = 'subtle',
  className = '',
}: UserAvatarProps) {
  const [failed, setFailed] = useState(false);
  const src = resolveAvatarUrl(uid, photoUrl);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const sizeCls = SIZE_CLASSES[size];
  const tone = FALLBACK_TONES[getToneIndex(uid || name || 'etamman')];

  const ringClass =
    ring === 'primary'
      ? 'ring-2 ring-[var(--primary)]/35 ring-offset-2 ring-offset-[var(--surface)]'
      : ring === 'coral'
      ? 'ring-2 ring-[var(--coral)]/55 ring-offset-2 ring-offset-[var(--surface)]'
      : ring === 'sage'
      ? 'ring-2 ring-[var(--sage)]/40 ring-offset-2 ring-offset-[var(--surface)]'
      : ring === 'subtle'
      ? 'ring-1 ring-[var(--line)]'
      : '';

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name || 'Profile portrait'}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeCls.box} rounded-full object-cover object-top bg-[var(--sand-card)] shrink-0 ${ringClass} ${className}`}
      />
    );
  }

  return (
    <span
      role="img"
      aria-label={name || 'Profile initials'}
      style={{ backgroundColor: tone.bg, color: tone.text }}
      className={`${sizeCls.box} ${sizeCls.text} rounded-full font-semibold inline-flex items-center justify-center shrink-0 select-none tracking-tight ${ringClass} ${className}`}
    >
      {getInitials(name)}
    </span>
  );
}
