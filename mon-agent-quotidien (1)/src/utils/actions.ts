import type {
  ActionCardData,
  ActionType,
  QuickActionConfig,
  SavedContact,
} from '../types.ts';

export const QUICK_ACTIONS: QuickActionConfig[] = [
  {
    id: 'message',
    label: 'Message',
    prefill: 'Prépare un message pour ',
  },
  {
    id: 'appel',
    label: 'Appel',
    prefill: 'Appelle ',
  },
  {
    id: 'rappel',
    label: 'Rappel',
    prefill: 'Rappelle-moi de ',
  },
  {
    id: 'ouvrir_appli',
    label: 'Ouvrir appli',
    prefill: "Ouvre l'appli ",
  },
  {
    id: 'identifier',
    label: 'Scanner l’écran',
    prefill: 'Analyse cet écran : ',
  },
];

export const SAMPLE_PROMPTS = [
  'Adrien, écris à Maman sur WhatsApp : Je rentre dans 15 minutes',
  'Adrien, quel est ce film ? Un homme rêve dans des rêves partagés avec une toupie',
  'Prépare un message pour Lucas',
  "Rappelle-moi d'acheter du pain à 18h",
];

export function getActionTypeLabel(type: ActionType): string {
  switch (type) {
    case 'message':
      return 'Message';
    case 'whatsapp':
      return 'WhatsApp';
    case 'appel':
      return 'Appel';
    case 'rappel':
      return 'Rappel';
    case 'ouvrir_appli':
      return 'Application';
    case 'identifier':
      return 'Identification';
    case 'note':
      return 'Mémo';
  }
}

export function normalizeTextForMatch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const KINSHIP_GROUPS: string[][] = [
  ['maman', 'mere', 'ma mere', 'moman', 'mama'],
  ['papa', 'pere', 'mon pere', 'paternel'],
  ['frere', 'mon frere'],
  ['soeur', 'ma soeur'],
  ['copine', 'ma copine', 'chérie', 'cherie'],
  ['copain', 'mon copain', 'cheri'],
];

function expandKinshipAliases(normalized: string): string[] {
  const stripped = normalized
    .replace(/^(?:mon|ma|mes)\s+/i, '')
    .trim();
  const aliases = new Set<string>([normalized]);
  if (stripped) aliases.add(stripped);
  for (const group of KINSHIP_GROUPS) {
    if (group.includes(normalized) || (stripped && group.includes(stripped))) {
      for (const alias of group) aliases.add(alias);
    }
  }
  return Array.from(aliases);
}

export function findContactByName(
  contacts: SavedContact[],
  recipient?: string
): SavedContact | undefined {
  if (!recipient) return undefined;
  const target = normalizeTextForMatch(recipient);
  if (!target) return undefined;
  const targetAliases = expandKinshipAliases(target);

  // 1. Exact match on name or relation (accent-insensitive + kinship aliases)
  const exact = contacts.find((c) => {
    const normName = normalizeTextForMatch(c.name);
    const normRel = c.relation ? normalizeTextForMatch(c.relation) : '';
    return (
      targetAliases.includes(normName) ||
      (normRel && targetAliases.includes(normRel))
    );
  });
  if (exact) return exact;

  // 2. First name, token, or relation match (e.g. "Sophie" -> "Sophie Martin")
  const partial = contacts.find((c) => {
    const normalizedName = normalizeTextForMatch(c.name);
    const tokens = normalizedName.split(/\s+/);
    const normalizedRelation = c.relation
      ? normalizeTextForMatch(c.relation)
      : '';
    return targetAliases.some(
      (alias) =>
        tokens.includes(alias) ||
        normalizedName.startsWith(`${alias} `) ||
        alias.startsWith(`${normalizedName} `) ||
        (normalizedRelation &&
          (normalizedRelation.includes(alias) ||
            alias.includes(normalizedRelation)))
    );
  });
  return partial;
}

export function sanitizePhoneForUri(phone?: string): string {
  if (!phone) return '';
  return phone.replace(/[^\d+]/g, '');
}

/**
 * Formats a phone number for https://wa.me/<numero>
 * Strips spaces/symbols, removes 00 prefix, converts French 10-digit 0X... to 33X...
 */
export function formatPhoneForWhatsApp(phone?: string): string {
  if (!phone) return '';
  let digits = phone.replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.length === 10 && digits.startsWith('0')) {
    digits = `33${digits.slice(1)}`;
  }
  return digits;
}

/**
 * Builds a WhatsApp web/app draft URL that works even when no phone number
 * is known yet (https://wa.me/?text=...), letting the user pick the contact in WhatsApp.
 */
export function buildWhatsAppDraftUrl(
  phone?: string,
  messageBody?: string
): string {
  const waNumber = formatPhoneForWhatsApp(phone);
  const text = encodeURIComponent((messageBody || '').trim());
  if (waNumber) {
    return text ? `https://wa.me/${waNumber}?text=${text}` : `https://wa.me/${waNumber}`;
  }
  return text ? `https://wa.me/?text=${text}` : 'https://wa.me/';
}

export type DraftTargetApp =
  | 'whatsapp'
  | 'sms'
  | 'mail'
  | 'telegram'
  | 'instagram'
  | 'signal'
  | 'messenger'
  | 'autre';

export function buildMultiAppDraftUrl(
  targetApp: DraftTargetApp | undefined,
  options: {
    phone?: string;
    recipient?: string;
    messageBody?: string;
    appLabel?: string;
  }
): { href: string; isExternalWeb: boolean; label: string } {
  const body = (options.messageBody || '').trim();
  const encodedBody = encodeURIComponent(body);
  const cleanPhone = sanitizePhoneForUri(options.phone);

  switch (targetApp) {
    case 'whatsapp':
      return {
        href: buildWhatsAppDraftUrl(options.phone, body),
        isExternalWeb: true,
        label: 'WhatsApp',
      };
    case 'telegram':
      return {
        href: encodedBody
          ? `https://t.me/share/url?url=&text=${encodedBody}`
          : 'https://t.me/',
        isExternalWeb: true,
        label: 'Telegram',
      };
    case 'mail': {
      const toAddress =
        options.recipient && options.recipient.includes('@')
          ? options.recipient.trim()
          : '';
      const params: string[] = [];
      if (encodedBody) params.push(`body=${encodedBody}`);
      const query = params.length > 0 ? `?${params.join('&')}` : '';
      return {
        href: `mailto:${toAddress}${query}`,
        isExternalWeb: false,
        label: 'Mail',
      };
    }
    case 'instagram':
      return {
        href: 'https://www.instagram.com/direct/inbox/',
        isExternalWeb: true,
        label: 'Instagram',
      };
    case 'signal':
      return {
        href: 'https://signal.me/',
        isExternalWeb: true,
        label: 'Signal',
      };
    case 'messenger':
      return {
        href: 'https://m.me/',
        isExternalWeb: true,
        label: 'Messenger',
      };
    case 'autre': {
      const resolved = resolveAppLink(options.appLabel);
      return {
        href: resolved.url,
        isExternalWeb: /^https?:\/\//i.test(resolved.url),
        label: options.appLabel || resolved.label,
      };
    }
    case 'sms':
    default: {
      const href = cleanPhone
        ? `sms:${cleanPhone}?&body=${encodedBody}`
        : `sms:?&body=${encodedBody}`;
      return { href, isExternalWeb: false, label: 'SMS' };
    }
  }
}

const APP_DIRECTORY: Array<{ keywords: string[]; label: string; url: string }> = [
  { keywords: ['whatsapp', 'wa'], label: 'WhatsApp', url: 'https://wa.me/' },
  {
    keywords: ['maps', 'google maps', 'plans', 'itinéraire', 'trajet'],
    label: 'Maps',
    url: 'https://maps.google.com/',
  },
  { keywords: ['waze'], label: 'Waze', url: 'https://waze.com/ul' },
  { keywords: ['youtube', 'yt'], label: 'YouTube', url: 'https://www.youtube.com/' },
  { keywords: ['spotify'], label: 'Spotify', url: 'https://open.spotify.com/' },
  { keywords: ['deezer'], label: 'Deezer', url: 'https://www.deezer.com/' },
  { keywords: ['gmail', 'mail', 'email', 'courrier'], label: 'Mail', url: 'mailto:' },
  {
    keywords: ['agenda', 'calendrier', 'calendar'],
    label: 'Agenda',
    url: 'https://calendar.google.com/',
  },
  {
    keywords: ['météo', 'meteo', 'temps'],
    label: 'Météo',
    url: 'https://www.google.com/search?q=meteo',
  },
  { keywords: ['telegram'], label: 'Telegram', url: 'https://t.me/' },
  { keywords: ['instagram', 'insta'], label: 'Instagram', url: 'https://www.instagram.com/' },
  { keywords: ['sncf', 'train'], label: 'SNCF Connect', url: 'https://www.sncf-connect.com/' },
  { keywords: ['doctolib'], label: 'Doctolib', url: 'https://www.doctolib.fr/' },
  { keywords: ['uber'], label: 'Uber', url: 'https://m.uber.com/' },
  { keywords: ['téléphone', 'telephone', 'appel'], label: 'Téléphone', url: 'tel:' },
  { keywords: ['sms', 'messages'], label: 'Messages', url: 'sms:' },
];

export function resolveAppLink(
  appName?: string,
  providedUrl?: string
): { label: string; url: string } {
  const cleanName = (appName || '').trim();
  const lower = cleanName.toLowerCase();

  for (const entry of APP_DIRECTORY) {
    if (entry.keywords.some((kw) => lower.includes(kw))) {
      return { label: cleanName || entry.label, url: entry.url };
    }
  }

  if (providedUrl && /^https?:\/\//i.test(providedUrl.trim())) {
    return {
      label: cleanName || 'Application',
      url: providedUrl.trim(),
    };
  }

  const query = encodeURIComponent(cleanName || 'application');
  return {
    label: cleanName || 'Application',
    url: `https://www.google.com/search?q=${query}`,
  };
}

export function buildActionHref(card: ActionCardData): {
  href: string | null;
  isExternalWeb: boolean;
} {
  if (card.actionType === 'whatsapp') {
    const waNumber = formatPhoneForWhatsApp(card.phone);
    if (!waNumber) {
      return { href: null, isExternalWeb: false };
    }
    const text = encodeURIComponent(card.messageBody || '');
    return {
      href: `https://wa.me/${waNumber}?text=${text}`,
      isExternalWeb: true,
    };
  }

  if (card.actionType === 'message') {
    const appLower = (card.appName || '').toLowerCase();
    if (appLower.includes('telegram')) {
      const link = buildMultiAppDraftUrl('telegram', {
        phone: card.phone,
        recipient: card.recipient,
        messageBody: card.messageBody,
      });
      return { href: link.href, isExternalWeb: link.isExternalWeb };
    }
    if (
      appLower.includes('mail') ||
      appLower.includes('courriel') ||
      appLower.includes('gmail')
    ) {
      const link = buildMultiAppDraftUrl('mail', {
        phone: card.phone,
        recipient: card.recipient,
        messageBody: card.messageBody,
      });
      return { href: link.href, isExternalWeb: link.isExternalWeb };
    }
    if (appLower.includes('instagram') || appLower.includes('insta')) {
      const link = buildMultiAppDraftUrl('instagram', {
        messageBody: card.messageBody,
      });
      return { href: link.href, isExternalWeb: link.isExternalWeb };
    }
    if (appLower.includes('signal')) {
      const link = buildMultiAppDraftUrl('signal', {
        messageBody: card.messageBody,
      });
      return { href: link.href, isExternalWeb: link.isExternalWeb };
    }
    if (appLower.includes('messenger')) {
      const link = buildMultiAppDraftUrl('messenger', {
        messageBody: card.messageBody,
      });
      return { href: link.href, isExternalWeb: link.isExternalWeb };
    }
    const cleanPhone = sanitizePhoneForUri(card.phone);
    const body = encodeURIComponent(card.messageBody || '');
    const href = cleanPhone ? `sms:${cleanPhone}?&body=${body}` : `sms:?&body=${body}`;
    return { href, isExternalWeb: false };
  }

  if (card.actionType === 'appel') {
    const cleanPhone = sanitizePhoneForUri(card.phone);
    if (!cleanPhone) {
      return { href: null, isExternalWeb: false };
    }
    return { href: `tel:${cleanPhone}`, isExternalWeb: false };
  }

  if (card.actionType === 'ouvrir_appli') {
    const resolved = resolveAppLink(card.appName, card.appUrl);
    const isWeb = /^https?:\/\//i.test(resolved.url);
    return { href: resolved.url, isExternalWeb: isWeb };
  }

  return { href: null, isExternalWeb: false };
}

export function formatHourMinute(isoString: string): string {
  try {
    return new Date(isoString).toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/**
 * Copies text reliably including on iPhone Safari / WebViews where
 * navigator.clipboard can be restricted or rejected outside direct gestures.
 */
export async function copyTextSafely(text: string): Promise<boolean> {
  const clean = text.trim();
  if (!clean) return false;

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(clean);
      return true;
    } catch {
      // Fall through to execCommand fallback for iOS Safari
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = clean;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, clean.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
