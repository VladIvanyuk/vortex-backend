import 'dotenv/config';
import { z } from 'zod';

// Only inspect the local inbox after an explicit browser registration.
const email = process.env.MAILPIT_EMAIL;
const checkDelivery = email ? it : it.skip;

async function readMailpit(path: string): Promise<unknown> {
  const response = await fetch('http://127.0.0.1:8025/api/v1/' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) throw new Error(`Mailpit HTTP ${response.status}`);
  return response.json();
}

checkDelivery('receives one VORTEX email in Mailpit', async () => {
  const recipient = z.email().parse(email);
  const query = encodeURIComponent('to:' + recipient);
  const address = z.object({ Address: z.string() });
  const summary = z.object({ ID: z.string(), To: z.array(address) });
  const inbox = z.object({ messages: z.array(summary) });
  const { messages } = inbox.parse(await readMailpit('search?query=' + query));
  const matches = messages.filter((message) =>
    message.To.some((to) => to.Address === recipient),
  );
  expect(matches.length).toBe(1);

  const message = z.object({
    From: address,
    To: z.array(address),
    Subject: z.string(),
    Text: z.string(),
  });
  const id = encodeURIComponent(matches[0].ID);
  const mail = message.parse(await readMailpit('message/' + id));
  const site = process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000';
  const sender = process.env.SMTP_FROM ?? 'noreply@vortex.test';
  const prefix = new URL(site).origin + '/verify-email#token=';
  const words = mail.Text.split(/\s+/);
  const links = words.filter((part) => part.startsWith(prefix));

  // Keep the email body and the live token out of Jest failure messages.
  expect(mail.To).toEqual([{ Address: recipient }]);
  expect(mail.From.Address).toBe(sender);
  expect(mail.Subject.includes('VORTEX')).toBe(true);
  expect(mail.Text.includes('24 часа')).toBe(true);
  expect(links.length).toBe(1);
  const token = links[0].slice(prefix.length);
  expect(/^[A-Za-z0-9_-]{43}$/.test(token)).toBe(true);
  expect(mail.Subject.includes(token)).toBe(false);
  expect(mail.Text.replace(links[0], '').includes(token)).toBe(false);
});
