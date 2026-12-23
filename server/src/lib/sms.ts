/**
 * Outgoing SMS for donor alerts (FR-11). The SRS assumes an SMS gateway;
 * none is configured for this project, so the "log" driver appends each
 * message to server/logs/sms.log (one JSON line per message). In tests
 * messages go to testSmsOutbox. A gateway driver can be added here.
 */
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { env, isTest, SERVER_ROOT } from '../config/env.js';

export interface SmsMessage {
  to: string;
  text: string;
}

export const testSmsOutbox: SmsMessage[] = [];
export const testSmsControl = { fail: false };

export async function sendSms(message: SmsMessage): Promise<void> {
  if (isTest) {
    if (testSmsControl.fail) throw new Error('Simulated SMS gateway failure');
    testSmsOutbox.push(message);
    return;
  }
  if (env.SMS_DRIVER === 'log') {
    const dir = path.join(SERVER_ROOT, 'logs');
    await mkdir(dir, { recursive: true });
    await appendFile(path.join(dir, 'sms.log'), `${JSON.stringify({ at: new Date().toISOString(), ...message })}\n`);
  }
}
