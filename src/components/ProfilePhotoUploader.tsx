import React, { useRef, useState } from 'react';
import { Camera, CheckCircle2, Loader2, Trash2, Upload } from 'lucide-react';
import type { Locale } from '../shared/types';
import {
  AvatarAccountRole,
  formatAvatarUploadError,
  removeProfilePhoto,
  uploadProfilePhoto,
} from '../lib/avatarUpload';
import { UserAvatar } from './UserAvatar';
import { Button } from './ui';

export interface ProfilePhotoUploaderProps {
  uid: string;
  role: AvatarAccountRole;
  name: string;
  photoUrl?: string | null;
  locale: Locale;
  onPhotoChanged: (nextUrl: string | null) => void;
  compact?: boolean;
}

export function ProfilePhotoUploader({
  uid,
  role,
  name,
  photoUrl,
  locale,
  onPhotoChanged,
  compact = false,
}: ProfilePhotoUploaderProps) {
  const ar = locale === 'ar';
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handlePickFile = () => {
    if (!uid || busy) return;
    setErrorMsg('');
    setSuccessMsg('');
    inputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset value so picking the same file again still triggers onChange
    e.target.value = '';
    if (!file || !uid) return;

    setErrorMsg('');
    setSuccessMsg('');
    setBusy('upload');
    try {
      const nextUrl = await uploadProfilePhoto({ uid, role, file });
      onPhotoChanged(nextUrl);
      setSuccessMsg(ar ? 'تم تحديث الصورة بنجاح.' : 'Photo updated.');
    } catch (err) {
      setErrorMsg(formatAvatarUploadError(err, locale));
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async () => {
    if (!uid || busy || !photoUrl) return;
    setErrorMsg('');
    setSuccessMsg('');
    setBusy('remove');
    try {
      await removeProfilePhoto({ uid, role });
      onPhotoChanged(null);
      setSuccessMsg(ar ? 'تم حذف الصورة الشخصية.' : 'Photo removed.');
    } catch (err) {
      setErrorMsg(formatAvatarUploadError(err, locale));
    } finally {
      setBusy(null);
    }
  };

  const triggerLabel = photoUrl
    ? ar
      ? 'تغيير الصورة'
      : 'Change photo'
    : ar
      ? 'رفع صورة'
      : 'Upload photo';

  return (
    <div className="space-y-3">
      <div className={`flex flex-wrap items-center gap-4 ${compact ? '' : 'sm:gap-5'}`}>
        <div className="relative shrink-0">
          <UserAvatar
            uid={uid}
            name={name}
            photoUrl={photoUrl}
            size="xl"
            ring="primary"
          />
          <button
            type="button"
            onClick={handlePickFile}
            disabled={busy !== null || !uid}
            aria-label={triggerLabel}
            className="absolute -bottom-1 -end-1 w-8 h-8 rounded-full bg-[var(--primary)] text-[var(--on-primary)] ring-2 ring-[var(--surface)] flex items-center justify-center cursor-pointer hover:opacity-90 disabled:opacity-60 transition-opacity"
          >
            {busy === 'upload' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Camera className="w-3.5 h-3.5" strokeWidth={2} />
            )}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/*"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <p className="font-semibold text-[var(--ink)] text-sm">
              {ar ? 'الصورة الشخصية' : 'Profile photo'}
            </p>
            <p className="text-xs text-[var(--mute)] leading-relaxed">
              {role === 'doctor'
                ? ar
                  ? 'تظهر للمرضى المرتبطين بك ولوحة الإدارة. JPG أو PNG أو WebP.'
                  : 'Visible to your linked patients and admins. JPG, PNG, or WebP.'
                : role === 'client'
                  ? ar
                    ? 'تظهر لك ولطبيبك المرتبط بحسابك. JPG أو PNG أو WebP.'
                    : 'Visible to you and your linked doctor. JPG, PNG, or WebP.'
                  : ar
                    ? 'تظهر في إعدادات حسابك. JPG أو PNG أو WebP.'
                    : 'Shown in your account settings. JPG, PNG, or WebP.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={handlePickFile}
              disabled={busy !== null || !uid}
              className="text-sm"
            >
              {busy === 'upload' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" strokeWidth={1.85} />
              )}
              <span>
                {busy === 'upload'
                  ? ar
                    ? 'جاري الرفع...'
                    : 'Uploading...'
                  : triggerLabel}
              </span>
            </Button>

            {photoUrl && (
              <Button
                type="button"
                variant="ghost"
                onClick={handleRemove}
                disabled={busy !== null || !uid}
                className="text-sm text-[var(--danger)]"
              >
                {busy === 'remove' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" strokeWidth={1.85} />
                )}
                <span>{ar ? 'حذف' : 'Remove'}</span>
              </Button>
            )}
          </div>
        </div>
      </div>

      {successMsg && (
        <div className="flex items-center gap-2 text-xs text-[var(--sage)] bg-[var(--sage-soft)]/50 border border-[var(--sage)]/30 rounded-[12px] px-3 py-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="text-xs text-[var(--danger)] bg-[var(--danger-soft)]/50 border border-[var(--danger)]/30 rounded-[12px] px-3 py-2 leading-relaxed"
        >
          {errorMsg}
        </div>
      )}
    </div>
  );
}
