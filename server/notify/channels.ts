import { sendNotification, WebPushError } from 'web-push';

/**
 * Outbound delivery channels. Each one is optional and switched on by env vars:
 *   Web Push:  VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: or https: contact)
 *   SMS:       TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_SMS_FROM
 *   WhatsApp:  TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM (e.g. whatsapp:+14155238886)
 * A channel never reports "sent" unless the provider accepted the message.
 */
export type ChannelName = 'push' | 'sms' | 'whatsapp';
export type DeliveryStatus = 'sent' | 'failed' | 'skipped';

export interface DeliveryResult {
  channel: ChannelName;
  status: DeliveryStatus;
  detail?: string;
  /** Push subscription that is gone (404/410) and should be deleted. */
  expiredSubscriptionId?: string;
}

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  urgent: boolean;
  notificationId: string;
}

export function channelConfig() {
  const twilio = Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
  return {
    push: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
    sms: twilio && Boolean(process.env.TWILIO_SMS_FROM),
    whatsapp: twilio && Boolean(process.env.TWILIO_WHATSAPP_FROM),
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
  };
}

export async function sendPush(subs: PushSubscriptionRecord[], payload: PushPayload): Promise<DeliveryResult[]> {
  const cfg = channelConfig();
  if (!cfg.push) return [{ channel: 'push', status: 'skipped', detail: 'push not configured' }];
  if (subs.length === 0) return [{ channel: 'push', status: 'skipped', detail: 'no device registered' }];
  const vapidDetails = {
    subject: process.env.VAPID_SUBJECT || 'mailto:support@etamman.com',
    publicKey: process.env.VAPID_PUBLIC_KEY!,
    privateKey: process.env.VAPID_PRIVATE_KEY!,
  };
  return Promise.all(
    subs.map(async (s): Promise<DeliveryResult> => {
      try {
        await sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(payload), {
          vapidDetails,
          TTL: payload.urgent ? 60 * 60 : 24 * 60 * 60,
          urgency: payload.urgent ? 'high' : 'normal',
          topic: payload.tag.slice(0, 32).replace(/[^A-Za-z0-9_-]/g, '_'),
        });
        return { channel: 'push', status: 'sent' };
      } catch (err) {
        const code = err instanceof WebPushError ? err.statusCode : 0;
        return {
          channel: 'push',
          status: 'failed',
          detail: code ? `HTTP ${code}` : (err as Error).message.slice(0, 120),
          expiredSubscriptionId: code === 404 || code === 410 ? s.id : undefined,
        };
      }
    })
  );
}

async function twilioSend(to: string, from: string, body: string): Promise<{ ok: boolean; detail: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const token = process.env.TWILIO_AUTH_TOKEN!;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: to, From: from, Body: body }).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.ok) {
    const json = (await res.json().catch(() => ({}))) as { sid?: string };
    return { ok: true, detail: json.sid ?? 'accepted' };
  }
  const text = await res.text().catch(() => '');
  return { ok: false, detail: `HTTP ${res.status} ${text.slice(0, 100)}` };
}

export function isE164(phone: string | undefined | null): phone is string {
  return !!phone && /^\+[1-9]\d{7,14}$/.test(phone);
}

export async function sendSms(phone: string | null, body: string): Promise<DeliveryResult> {
  const cfg = channelConfig();
  if (!cfg.sms) return { channel: 'sms', status: 'skipped', detail: 'sms not configured' };
  if (!isE164(phone)) return { channel: 'sms', status: 'skipped', detail: 'no phone number' };
  try {
    const r = await twilioSend(phone, process.env.TWILIO_SMS_FROM!, body);
    return { channel: 'sms', status: r.ok ? 'sent' : 'failed', detail: r.detail };
  } catch (err) {
    return { channel: 'sms', status: 'failed', detail: (err as Error).message.slice(0, 120) };
  }
}

export async function sendWhatsApp(phone: string | null, body: string): Promise<DeliveryResult> {
  const cfg = channelConfig();
  if (!cfg.whatsapp) return { channel: 'whatsapp', status: 'skipped', detail: 'whatsapp not configured' };
  if (!isE164(phone)) return { channel: 'whatsapp', status: 'skipped', detail: 'no phone number' };
  try {
    const r = await twilioSend(`whatsapp:${phone}`, process.env.TWILIO_WHATSAPP_FROM!, body);
    return { channel: 'whatsapp', status: r.ok ? 'sent' : 'failed', detail: r.detail };
  } catch (err) {
    return { channel: 'whatsapp', status: 'failed', detail: (err as Error).message.slice(0, 120) };
  }
}
