import { initializeApp } from 'firebase/app';
import {
  ConfirmationResult,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  linkWithPhoneNumber,
  RecaptchaVerifier,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  updatePassword,
  User,
} from 'firebase/auth';
import { doc, getDocFromServer, initializeFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { Locale } from '../shared/types';

const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  // Force HTTP long-polling so proxied/iframe previews do not stall 10s on WebChannel streams.
  { experimentalForceLongPolling: true },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export { linkWithPhoneNumber, RecaptchaVerifier, signInWithPhoneNumber };
export type { ConfirmationResult };

export function phoneToAliasEmail(e164Phone: string): string {
  const digits = e164Phone.replace(/[^\d]/g, '');
  return `p${digits}@phone.itmen.app`;
}

export async function signInWithPhonePassword(e164Phone: string, password: string): Promise<void> {
  await signInWithEmailAndPassword(auth, phoneToAliasEmail(e164Phone), password);
}

export async function setupPhoneAccountPassword(user: User, password: string): Promise<void> {
  if (!user.phoneNumber) {
    throw new Error('Verified phone number is required before setting a password.');
  }
  const hasPassword = user.providerData.some((p) => p.providerId === 'password');
  if (hasPassword) {
    await updatePassword(user, password);
  } else {
    const cred = EmailAuthProvider.credential(phoneToAliasEmail(user.phoneNumber), password);
    await linkWithCredential(user, cred);
  }
  await user.reload();
  await user.getIdToken(true);
}

export function formatFirebaseAuthError(
  err: unknown,
  locale: Locale,
  context: 'phone' | 'google' | 'password' = 'google'
): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  if (
    msg.includes('region enabled') ||
    msg.includes('SMS unable to be sent') ||
    msg.includes('SMS_REGION')
  ) {
    return locale === 'ar'
      ? 'إرسال رسائل SMS لهذه الدولة غير مفعّل بعد في Firebase. افتح Firebase Console ← Authentication ← Settings ← SMS region policy وأضف الدولة (مصر/الإمارات/السعودية) إلى قائمة السماح، أو أضف رقمك في Phone numbers for testing للاختبار فورًا.'
      : 'SMS for this country/region is blocked by Firebase SMS region policy. Go to Firebase Console → Authentication → Settings → SMS region policy and allow this country, or add a test number under Phone → Phone numbers for testing.';
  }
  if (code === 'auth/billing-not-enabled' || msg.includes('BILLING_NOT_ENABLED')) {
    return locale === 'ar'
      ? 'إرسال رسائل SMS الحقيقية يتطلب تفعيل خطة الدفع (Blaze) في مشروع Firebase، أو يمكنك إضافة رقم اختبار في Authentication → Sign-in method → Phone → Phone numbers for testing مجانًا.'
      : 'Sending real SMS requires Firebase Blaze billing, or you can add a free test phone number under Authentication → Sign-in method → Phone → Phone numbers for testing.';
  }
  if (code === 'auth/operation-not-allowed' || msg.includes('operation-not-allowed')) {
    if (context === 'password') {
      return locale === 'ar'
        ? 'تسجيل الدخول بكلمة المرور غير مفعّل بعد في Firebase Console. افتح مشروع cupachat ← Authentication ← Sign-in method وفعّل Email/Password.'
        : 'Password sign-in is not enabled yet in Firebase Console. Go to project cupachat → Authentication → Sign-in method and enable Email/Password.';
    }
    if (context === 'phone') {
      return locale === 'ar'
        ? 'رفض Firebase إرسال رسالة OTP لهذا الرقم (auth/operation-not-allowed). تأكد أولًا من تفعيل Phone في مشروع cupachat، ثم افتح Firebase Console ← Authentication ← Settings ← SMS region policy واسمح بدولة الرقم (مثل مصر +20 أو الإمارات +971 أو السعودية +966)، أو أضف الرقم في Phone → Phone numbers for testing للاختبار فورًا.'
        : 'Firebase blocked the Phone OTP request (auth/operation-not-allowed). Make sure Phone is enabled in project cupachat AND go to Authentication → Settings → SMS region policy to allow this country (e.g. Egypt, UAE, Saudi Arabia), or add a test number under Phone → Phone numbers for testing.';
    }
    return locale === 'ar'
      ? 'طريقة الدخول هذه غير مفعّلة بعد في مشروع cupachat داخل Firebase Console (Authentication → Sign-in method).'
      : 'This sign-in method is not enabled yet in Firebase Console for project cupachat (Authentication → Sign-in method).';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return locale === 'ar'
      ? 'رقم الموبايل أو كلمة المرور غير صحيحة، أو لم تُعيّن كلمة مرور لهذا الرقم بعد. استخدم تبويب «أول مرة (OTP)» أو «نسيت كلمة المرور؟» لتعيينها.'
      : 'Incorrect phone number or password, or no password has been set for this number yet. Use "First time (OTP)" or "Forgot password" to set one.';
  }
  if (code === 'auth/weak-password') {
    return locale === 'ar'
      ? 'كلمة المرور ضعيفة جدًا. استخدم 6 أحرف أو أرقام على الأقل.'
      : 'Password is too weak. Please enter at least 6 characters.';
  }
  if (
    code === 'auth/credential-already-in-use' ||
    code === 'auth/account-exists-with-different-credential' ||
    code === 'auth/email-already-in-use'
  ) {
    if (context === 'phone') {
      return locale === 'ar'
        ? 'رقم الموبايل هذا مرتبط بالفعل بحساب آخر في النظام. استخدم رقمًا آخر أو سجّل الدخول بهذا الرقم.'
        : 'This mobile number is already linked to another account. Use a different number or sign in with that phone.';
    }
    return locale === 'ar'
      ? 'هذا الرقم مرتبط بالفعل بكلمة مرور سابقة. يمكنك الدخول بكلمة المرور أو استعادتها عبر OTP.'
      : 'This phone number already has a password linked. Sign in with your password or reset it via OTP.';
  }
  if (code === 'auth/provider-already-linked') {
    return locale === 'ar'
      ? 'هذا الحساب مرتبط برقم موبايل بالفعل.'
      : 'This account already has a phone number linked.';
  }
  if (code === 'auth/requires-recent-login') {
    return locale === 'ar'
      ? context === 'phone'
        ? 'يرجى تسجيل الخروج والدخول بجوجل مرة أخرى ثم تأكيد رقم الموبايل.'
        : 'يرجى تأكيد رمز OTP مرة أخرى لتحديث كلمة المرور.'
      : context === 'phone'
      ? 'Please sign out and sign in with Google again before confirming your phone number.'
      : 'Please verify a fresh OTP code to update your password.';
  }
  if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
    return locale === 'ar'
      ? `النطاق (${host}) غير مضاف في Authorized domains داخل Firebase Console.`
      : `Domain (${host}) is not listed under Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
    return locale === 'ar'
      ? 'المتصفح حجب نافذة Google. اسمح بالنوافذ المنبثقة أو استخدم الدخول برقم الموبايل.'
      : 'Browser blocked the Google popup. Allow popups or sign in using your phone number below.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return locale === 'ar'
      ? 'تم إغلاق نافذة تسجيل الدخول قبل الإتمام. جرّب تاني أو استخدم رقم الموبايل.'
      : 'Sign-in popup was closed before completion. Try again or use your phone number.';
  }
  if (code === 'auth/invalid-phone-number') {
    return locale === 'ar'
      ? 'رقم الموبايل غير صحيح. تأكد من كود الدولة والأرقام (مثال: 201012345678+).'
      : 'Invalid phone number. Check country code and digits (e.g. +201012345678).';
  }
  if (code === 'auth/invalid-verification-code') {
    return locale === 'ar'
      ? 'رمز التحقق (OTP) غير صحيح. راجع الأرقام الـ 6 وحاول مرة تانية.'
      : 'Invalid verification code (OTP). Check the 6 digits and try again.';
  }
  if (code === 'auth/code-expired') {
    return locale === 'ar'
      ? 'انتهت صلاحية الرمز. اضغط «إعادة إرسال الرمز».'
      : 'Verification code expired. Request a new OTP code.';
  }
  if (code === 'auth/too-many-requests') {
    return locale === 'ar'
      ? 'محاولات كثيرة متتالية. انتظر دقيقة ثم أعد المحاولة.'
      : 'Too many attempts. Please wait a minute before trying again.';
  }
  if (
    code === 'auth/captcha-check-failed' ||
    code === 'auth/missing-recaptcha-token' ||
    msg.includes('already been rendered')
  ) {
    return locale === 'ar'
      ? 'تعذر التحقق الأمني (reCAPTCHA). حاول الضغط على إرسال الرمز مرة أخرى.'
      : 'Security verification (reCAPTCHA) needs a fresh attempt. Please tap Send OTP again.';
  }
  if (code === 'auth/network-request-failed') {
    return locale === 'ar'
      ? 'مشكلة في الاتصال بالإنترنت أثناء تسجيل الدخول.'
      : 'Network error during sign-in. Check your internet connection.';
  }
  return msg || (locale === 'ar' ? 'تعذر تسجيل الدخول' : 'Sign-in failed');
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return true;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('the client is offline')) {
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }
        console.error('Please check your Firebase configuration — client is offline.');
        return false;
      }
      return true;
    }
  }
  return false;
}

testConnection();
