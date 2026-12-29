import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePhoneForSms, resolveConfiguredSmsProvider, sendSms } from './sms-provider';

test('normalizePhoneForSms converts Nigerian local numbers to 234 E.164 digits', () => {
  assert.equal(normalizePhoneForSms('0803 123 4567'), '2348031234567');
  assert.equal(normalizePhoneForSms('+234-803-123-4567'), '2348031234567');
  assert.equal(normalizePhoneForSms('002348031234567'), '2348031234567');
});

test('resolveConfiguredSmsProvider respects explicit SMS_PROVIDER and falls back to Termii first', () => {
  assert.equal(resolveConfiguredSmsProvider({}), null);
  assert.equal(resolveConfiguredSmsProvider({ TERMII_API_KEY: 'tk' }), 'termii');
  assert.equal(
    resolveConfiguredSmsProvider({
      TERMII_API_KEY: 'tk',
      SMS_WEBHOOK_URL: 'https://sms.example.com/send',
      SMS_PROVIDER: 'generic_http',
    }),
    'generic_http',
  );
  assert.equal(
    resolveConfiguredSmsProvider({
      TWILIO_ACCOUNT_SID: 'AC1',
      TWILIO_AUTH_TOKEN: 'tok',
      TWILIO_FROM_NUMBER: '+15550001111',
    }),
    'twilio',
  );
  assert.equal(
    resolveConfiguredSmsProvider({
      AT_API_KEY: 'ak',
      AT_USERNAME: 'sandbox',
    }),
    'africastalking',
  );
});

test('sendSms returns structured non-throwing error when no provider is configured', async () => {
  const result = await sendSms({ to: '08031234567', message: 'Test PIN 123456' }, {});
  assert.equal(result.sent, false);
  assert.equal(result.provider, 'none');
  assert.ok(result.error?.includes('No SMS provider configured'));
});
