// Referral links: every owner gets a short code from their account id. A visitor who arrives via
// /register?ref=<code> on the website has the code saved on their new account as `referredBy`.
export const SITE_URL = 'https://propithub.web.app';

export const getReferralCode = (userId?: string | null): string =>
  (userId || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 8);

export const buildInviteLink = (code: string): string =>
  code ? `${SITE_URL}/register?ref=${encodeURIComponent(code)}` : `${SITE_URL}/register`;

export const buildShareMessage = (link: string): string =>
  `I use Propithub to collect rent, send receipts and manage repairs without chasing tenants on WhatsApp. ` +
  `14-day free trial, no card: ${link}`;

export const buildWhatsAppUrl = (link: string): string =>
  `https://wa.me/?text=${encodeURIComponent(buildShareMessage(link))}`;

export const buildLinkedInUrl = (link: string): string =>
  `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}`;
