import { deleteField, doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { Locale } from '../shared/types';

export type AvatarAccountRole = 'client' | 'doctor' | 'admin';

const MAX_RAW_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_DATA_URL_LENGTH = 26000; // ~19 KB binary max — well within Firestore's 1 MB doc limit and <= 28000 rule cap
const ENCODING_LADDER: Array<{ size: number; quality: number }> = [
  { size: 160, quality: 0.78 },
  { size: 160, quality: 0.64 },
  { size: 160, quality: 0.5 },
  { size: 128, quality: 0.62 },
  { size: 128, quality: 0.46 },
  { size: 96, quality: 0.5 },
];

function loadImageElement(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('INVALID_IMAGE'));
    };
    img.src = objectUrl;
  });
}

async function decodeImageSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback for browsers that fail createImageBitmap on some mobile image formats
    }
  }
  const img = await loadImageElement(file);
  return {
    source: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    cleanup: () => {},
  };
}

async function encodeCompactAvatarDataUrl(file: File): Promise<string> {
  const { source, width, height, cleanup } = await decodeImageSource(file);
  try {
    if (width <= 0 || height <= 0) {
      throw new Error('INVALID_IMAGE');
    }

    const side = Math.min(width, height);
    const sx = (width - side) / 2;
    // Slight upward bias so faces stay centered in portraits
    const sy = Math.max(0, Math.min(height - side, (height - side) * 0.25));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('CANVAS_UNAVAILABLE');
    }

    let lastDataUrl = '';
    for (const step of ENCODING_LADDER) {
      canvas.width = step.size;
      canvas.height = step.size;
      // Warm sand fill so transparent PNGs/WebPs blend with the Etamman palette
      ctx.fillStyle = '#F4EFE6';
      ctx.fillRect(0, 0, step.size, step.size);
      ctx.drawImage(source, sx, sy, side, side, 0, 0, step.size, step.size);

      const candidate = canvas.toDataURL('image/jpeg', step.quality);
      lastDataUrl = candidate;
      if (
        candidate.startsWith('data:image/jpeg;base64,') &&
        candidate.length <= MAX_DATA_URL_LENGTH
      ) {
        return candidate;
      }
    }

    if (lastDataUrl.startsWith('data:image/jpeg;base64,') && lastDataUrl.length <= 28000) {
      return lastDataUrl;
    }
    throw new Error('IMAGE_TOO_COMPLEX');
  } finally {
    cleanup();
  }
}

export function formatAvatarUploadError(err: unknown, locale: Locale): string {
  const ar = locale === 'ar';
  const msg = err instanceof Error ? err.message : String(err || '');

  if (msg === 'INVALID_TYPE') {
    return ar
      ? 'يرجى اختيار ملف صورة صالح (JPG أو PNG أو WebP).'
      : 'Please choose a valid image file (JPG, PNG, or WebP).';
  }
  if (msg === 'FILE_TOO_LARGE') {
    return ar
      ? 'حجم الصورة كبير جدًا (الحد الأقصى 10 ميجابايت).'
      : 'Image file is too large (maximum 10 MB).';
  }
  if (msg === 'INVALID_IMAGE') {
    return ar
      ? 'تعذر قراءة ملف الصورة. جرّب صورة JPG أو PNG أخرى.'
      : 'Could not read this image file. Please try another JPG or PNG.';
  }
  if (msg === 'IMAGE_TOO_COMPLEX') {
    return ar
      ? 'تعذر ضغط الصورة بالحجم المطلوب. جرّب صورة أخرى أصغر.'
      : 'Could not compress this image to the required size. Please try a different photo.';
  }
  if (msg.includes('permission-denied') || msg.includes('PERMISSION_DENIED') || msg.includes('Missing or insufficient permissions')) {
    return ar
      ? 'لا توجد صلاحية لحفظ الصورة حاليًا. حاول تسجيل الخروج والدخول مرة أخرى.'
      : 'Permission denied while saving your photo. Please sign out and sign back in.';
  }
  if (msg.includes('network') || msg.includes('offline') || msg.includes('unavailable')) {
    return ar
      ? 'تأكد من الاتصال بالإنترنت ثم حاول مرة أخرى.'
      : 'Please check your internet connection and try again.';
  }
  return ar
    ? 'تعذر حفظ الصورة الآن. حاول مرة أخرى.'
    : 'Could not save photo right now. Please try again.';
}

async function syncPhotoUrlToFirestore(
  uid: string,
  role: AvatarAccountRole,
  photoUrl: string | null
): Promise<void> {
  const value = photoUrl === null ? deleteField() : photoUrl;

  const userRef = doc(db, 'users', uid);
  try {
    await updateDoc(userRef, {
      photoUrl: value,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }

  if (role === 'client') {
    const subjRef = doc(db, 'subjects', uid);
    try {
      const snap = await getDoc(subjRef);
      if (snap.exists()) {
        await updateDoc(subjRef, {
          photoUrl: value,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `subjects/${uid}`);
    }
  } else if (role === 'doctor') {
    const docRef = doc(db, 'doctors', uid);
    try {
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        await updateDoc(docRef, {
          photoUrl: value,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `doctors/${uid}`);
    }
  }
}

export async function uploadProfilePhoto(params: {
  uid: string;
  role: AvatarAccountRole;
  file: File;
}): Promise<string> {
  const { uid, role, file } = params;
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('INVALID_TYPE');
  }
  if (file.size > MAX_RAW_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }

  const dataUrl = await encodeCompactAvatarDataUrl(file);
  await syncPhotoUrlToFirestore(uid, role, dataUrl);
  return dataUrl;
}

export async function removeProfilePhoto(params: {
  uid: string;
  role: AvatarAccountRole;
}): Promise<void> {
  const { uid, role } = params;
  await syncPhotoUrlToFirestore(uid, role, null);
}
