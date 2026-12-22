import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../../config/env.validation';
import nodemailer, {
  Mail,
  SMTPSentMessageInfo,
  SMTPTransportOptions,
} from 'nodemailer';

export type VerificationEmail = {
  email: string;
  token: string;
};

@Injectable()
export class VerificationEmailService {
  private readonly transporter: Mail<SMTPSentMessageInfo, SMTPTransportOptions>;

  constructor(private readonly config: ConfigService<Environment, true>) {
    this.transporter = nodemailer.createTransport({
      host: this.config.get('SMTP_HOST'),
      port: this.config.get('SMTP_PORT'),
      secure: false,
    });
  }

  async sendVerificationEmail(input: VerificationEmail): Promise<void> {
    const link = `${this.config.get('FRONTEND_ORIGIN')}/verify-email#token=${input.token}`;

    try {
      await this.transporter.sendMail({
        from: this.config.get('SMTP_FROM'),
        to: input.email,
        subject: 'VORTEX — Подтверждение электронной почты',
        text: [
          'Для завершения регистрации подтвердите адрес электронной почты по ссылке ниже.',
          link,
          'Ссылка действительна в течение 24 часов.',
          'Если вы не регистрировались в VORTEX, проигнорируйте это письмо.',
        ].join('\n\n'),
      });
    } catch {
      throw new Error('Не удалось отправить письмо подтверждения');
    }
  }
}
