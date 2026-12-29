export type SmsProviderName = 'termii' | 'twilio' | 'africastalking' | 'generic_http';

export interface SmsMessage {
  to: string;
  message: string;
  senderId?: string | null;
}

export interface SmsSendResult {
  sent: boolean;
  provider: SmsProviderName | 'none';
  messageId?: string | null;
  error?: string | null;
}

/** Normalizes Nigerian & international phone numbers to digits-only E.164 (without +). */
export function normalizePhoneForSms(rawPhone: string): string {
  const cleaned = rawPhone.replace(/[^\d+]/g, '');
  if (cleaned.startsWith('+')) return cleaned.slice(1);
  if (cleaned.startsWith('00')) return cleaned.slice(2);
  if (cleaned.startsWith('0') && cleaned.length === 11) return `234${cleaned.slice(1)}`;
  return cleaned;
}

/** Selects the configured SMS provider based on SMS_PROVIDER env var or first available credentials. */
export function resolveConfiguredSmsProvider(env: Record<string, string | undefined> = process.env): SmsProviderName | null {
  const explicit = env.SMS_PROVIDER?.trim().toLowerCase();
  if (explicit === 'termii' && env.TERMII_API_KEY) return 'termii';
  if (explicit === 'twilio' && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER) return 'twilio';
  if (explicit === 'africastalking' && env.AT_API_KEY && env.AT_USERNAME) return 'africastalking';
  if (explicit === 'generic_http' && env.SMS_WEBHOOK_URL) return 'generic_http';

  // Auto-detect first configured provider (Termii prioritized for Nigeria).
  if (env.TERMII_API_KEY) return 'termii';
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER) return 'twilio';
  if (env.AT_API_KEY && env.AT_USERNAME) return 'africastalking';
  if (env.SMS_WEBHOOK_URL) return 'generic_http';
  return null;
}

async function sendViaTermii(input: SmsMessage, env: Record<string, string | undefined>): Promise<SmsSendResult> {
  const apiKey = env.TERMII_API_KEY!;
  const baseUrl = (env.TERMII_BASE_URL || 'https://v3.api.termii.com').replace(/\/$/, '');
  const sender = (input.senderId || env.TERMII_SENDER_ID || 'LodgeCore').slice(0, 11);
  const channel = env.TERMII_CHANNEL || 'generic';
  const to = normalizePhoneForSms(input.to);

  const res = await fetch(`${baseUrl}/api/sms/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to,
      from: sender,
      sms: input.message,
      type: 'plain',
      channel,
      api_key: apiKey,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { code?: string; message_id?: string; message?: string };
  const sent = res.ok && (data.code === 'ok' || Boolean(data.message_id));
  return {
    sent,
    provider: 'termii',
    messageId: data.message_id ?? null,
    error: sent ? null : data.message || `Termii HTTP ${res.status}`,
  };
}

async function sendViaTwilio(input: SmsMessage, env: Record<string, string | undefined>): Promise<SmsSendResult> {
  const sid = env.TWILIO_ACCOUNT_SID!;
  const token = env.TWILIO_AUTH_TOKEN!;
  const from = input.senderId || env.TWILIO_FROM_NUMBER!;
  const to = `+${normalizePhoneForSms(input.to)}`;
  const body = new URLSearchParams({ To: to, From: from, Body: input.message });

  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });
  const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
  return {
    sent: res.ok && Boolean(data.sid),
    provider: 'twilio',
    messageId: data.sid ?? null,
    error: res.ok ? null : data.message || `Twilio HTTP ${res.status}`,
  };
}

async function sendViaAfricasTalking(input: SmsMessage, env: Record<string, string | undefined>): Promise<SmsSendResult> {
  const apiKey = env.AT_API_KEY!;
  const username = env.AT_USERNAME!;
  const baseUrl = (env.AT_BASE_URL || 'https://api.africastalking.com').replace(/\/$/, '');
  const to = `+${normalizePhoneForSms(input.to)}`;
  const params = new URLSearchParams({ username, to, message: input.message });
  const from = input.senderId || env.AT_SENDER_ID;
  if (from) params.set('from', from);

  const res = await fetch(`${baseUrl}/version1/messaging`, {
    method: 'POST',
    headers: {
      apiKey,
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });
  const data = (await res.json().catch(() => ({}))) as {
    SMSMessageData?: { Recipients?: Array<{ status?: string; messageId?: string }> };
  };
  const recipient = data.SMSMessageData?.Recipients?.[0];
  const sent = res.ok && Boolean(recipient?.status?.toLowerCase().includes('success'));
  return {
    sent,
    provider: 'africastalking',
    messageId: recipient?.messageId ?? null,
    error: sent ? null : recipient?.status || `Africa's Talking HTTP ${res.status}`,
  };
}

async function sendViaGenericHttp(input: SmsMessage, env: Record<string, string | undefined>): Promise<SmsSendResult> {
  const url = env.SMS_WEBHOOK_URL!;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (env.SMS_WEBHOOK_TOKEN) {
    headers.Authorization = `Bearer ${env.SMS_WEBHOOK_TOKEN}`;
  }
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      to: `+${normalizePhoneForSms(input.to)}`,
      from: input.senderId || env.SMS_SENDER_ID || 'LodgeCore',
      message: input.message,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; messageId?: string; message?: string };
  return {
    sent: res.ok,
    provider: 'generic_http',
    messageId: data.messageId ?? data.id ?? null,
    error: res.ok ? null : data.message || `SMS webhook HTTP ${res.status}`,
  };
}

/**
 * Pluggable multi-provider SMS sender.
 * Supports Termii (default for Nigeria), Twilio, Africa's Talking, and any generic HTTP SMS API.
 * Never throws: returns a structured result so callers can fall back cleanly.
 */
export async function sendSms(input: SmsMessage, env: Record<string, string | undefined> = process.env): Promise<SmsSendResult> {
  const provider = resolveConfiguredSmsProvider(env);
  if (!provider) {
    return {
      sent: false,
      provider: 'none',
      error: 'No SMS provider configured (set TERMII_API_KEY, TWILIO_*, AT_*, or SMS_WEBHOOK_URL).',
    };
  }
  try {
    switch (provider) {
      case 'termii':
        return await sendViaTermii(input, env);
      case 'twilio':
        return await sendViaTwilio(input, env);
      case 'africastalking':
        return await sendViaAfricasTalking(input, env);
      case 'generic_http':
        return await sendViaGenericHttp(input, env);
    }
  } catch (err) {
    return {
      sent: false,
      provider,
      error: err instanceof Error ? err.message : 'SMS send failed',
    };
  }
}
