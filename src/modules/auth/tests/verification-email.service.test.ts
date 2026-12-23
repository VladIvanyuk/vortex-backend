import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { VerificationEmailService } from '../services/verification-email.service';

const mockSendMail = jest.fn<Promise<unknown>, [Record<string, string>]>();
const mockCreateTransport = jest.fn();

jest.mock('nodemailer', () => ({
  createTransport: (options: unknown) => {
    mockCreateTransport(options);
    return { sendMail: mockSendMail };
  },
}));

describe('Отправка письма подтверждения', () => {
  const config = {
    FRONTEND_ORIGIN: 'https://players.example.test:8443',
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: 2525,
    SMTP_FROM: 'noreply@example.test',
  };
  const input = {
    email: 'player+test@example.test',
    token: 'aB_9-' + 'X'.repeat(38),
  };
  let service: VerificationEmailService;

  beforeEach(async () => {
    mockCreateTransport.mockClear();
    mockSendMail.mockReset().mockResolvedValue({ accepted: [input.email] });
    const module = await Test.createTestingModule({
      providers: [
        VerificationEmailService,
        { provide: ConfigService, useValue: new ConfigService(config) },
      ],
    }).compile();
    service = module.get(VerificationEmailService);
  });

  it('Использует заданный сервер SMTP и одного получателя', async () => {
    await service.sendVerificationEmail(input);

    expect(mockCreateTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: config.SMTP_HOST,
        port: config.SMTP_PORT,
      }),
    );
    expect(mockSendMail).toHaveBeenCalledTimes(1);
    const [message] = mockSendMail.mock.calls[0];
    expect(message.from).toBe(config.SMTP_FROM);
    expect(message.to).toBe(input.email);
    expect(message.cc).toBeUndefined();
    expect(message.bcc).toBeUndefined();
    expect(message.subject).toContain('VORTEX');
    expect(message.subject).not.toContain(input.token);
  });

  it('Помещает токен только во фрагмент ссылки', async () => {
    await service.sendVerificationEmail(input);

    const [{ text }] = mockSendMail.mock.calls[0];
    const link = config.FRONTEND_ORIGIN + '/verify-email#token=' + input.token;
    expect(text).toContain(link);
    expect(text.replace(link, '')).not.toContain(input.token);
    expect(text).toContain('24');
  });

  it('Скрывает исходную ошибку при сбое SMTP', async () => {
    mockSendMail.mockRejectedValueOnce(new Error('SMTP: ' + input.token));

    await expect(service.sendVerificationEmail(input)).rejects.toThrow(
      /^Не удалось отправить письмо подтверждения$/,
    );
    expect(mockSendMail).toHaveBeenCalledTimes(1);
  });
});
