import type { EmailPort, OutgoingEmail, SmsPort } from '@vetos/jobs';
import type { JsonLogger } from '@vetos/utils/server';
import { ProviderClient, expectOk } from './http';

export class LogEmailAdapter implements EmailPort {
  constructor(private readonly logger: JsonLogger) {}

  async send(message: OutgoingEmail, key: string): Promise<void> {
    this.logger.info('email.logged', {
      key,
      subject: message.subject,
      files: message.attachments?.length ?? 0,
    });
  }
}

export class SendGridEmailAdapter implements EmailPort {
  private readonly client = new ProviderClient('sendgrid');

  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(m: OutgoingEmail, key: string): Promise<void> {
    const response = await this.client.request('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: m.to }], custom_args: { key } }],
        from: { email: this.from, name: 'VetOS' },
        subject: m.subject,
        content: [
          { type: 'text/plain', value: m.text },
          { type: 'text/html', value: m.html },
        ],
        ...(m.attachments?.length
          ? {
              attachments: m.attachments.map((a) => ({
                filename: a.name,
                type: a.type,
                content: a.content.toString('base64'),
              })),
            }
          : {}),
      }),
    });
    await expectOk(response, 'SendGrid');
  }
}

export class LogSmsAdapter implements SmsPort {
  constructor(private readonly logger: JsonLogger) {}

  async send(_to: string, body: string, key: string): Promise<void> {
    this.logger.info('sms.logged', { key, length: body.length });
  }
}

export class TwilioSmsAdapter implements SmsPort {
  private readonly client = new ProviderClient('twilio');

  constructor(
    private readonly sid: string,
    private readonly token: string,
    private readonly from: string,
  ) {}

  async send(to: string, body: string, key: string): Promise<void> {
    const response = await this.client.request(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(this.sid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          authorization: `Basic ${Buffer.from(`${this.sid}:${this.token}`).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded',
          'i-twilio-idempotency-token': key,
        },
        body: new URLSearchParams({ To: to, From: this.from, Body: body }),
      },
    );
    await expectOk(response, 'Twilio');
  }
}
