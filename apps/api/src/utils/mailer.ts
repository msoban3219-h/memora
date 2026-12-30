import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Tests read sent mail from here. It stays empty in other environments. */
export const testOutbox: Mail[] = [];
const transport = env.SMTP_URL ? nodemailer.createTransport(env.SMTP_URL) : null;

export async function sendMail(mail: Mail): Promise<void> {
  if (env.NODE_ENV === 'test') {
    testOutbox.push(mail);
    return;
  }
  if (transport) {
    await transport.sendMail({ from: env.MAIL_FROM, ...mail });
    return;
  }
  // Production requires SMTP_URL, so this only happens on a developer's machine.
  logger.warn(`SMTP_URL is not set. Email to ${mail.to}:\n${mail.text}`);
}
