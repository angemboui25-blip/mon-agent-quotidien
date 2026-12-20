import type { ActionCardData, SavedContact } from '../types.ts';
import {
  type DraftTargetApp,
  findContactByName,
  resolveAppLink,
  sanitizePhoneForUri,
} from './actions.ts';

export interface LocalActionMatch {
  reply: string;
  card?: ActionCardData;
  isInstantReply?: boolean;
  needsClarification?: boolean;
  missingContact?: boolean;
  needsMessageBody?: boolean;
  intentAction?: 'whatsapp' | 'message' | 'appel';
  targetApp?: DraftTargetApp;
  targetAppLabel?: string;
  appUnspecified?: boolean;
  recipient?: string;
  draftMessage?: string;
}

function makeCardId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Normalizes common French voice-dictation typos, cut-off words and homophones
 * before matching local actions or routing bubble commands.
 */
export function normalizeSpokenFrench(raw: string): string {
  return raw
    .trim()
    .replace(/\b(?:[àa]\s+pelle|a\s+pel(?:le)?|apelle)\b/gi, 'appelle')
    .replace(/\b(?:t[eé]l[eé]fon(?:e)?)\b/gi, 'téléphone')
    .replace(/\b(?:ouates?\s*ap+|watts?\s*ap+|what['’]?s?\s*app?)\b/gi, 'WhatsApp')
    .replace(/\b(?:t[eé]l[eé]gram(?:me)?|tele\s*gram)\b/gi, 'Telegram')
    .replace(/\b(?:essemesse|s\.?\s*m\.?\s*s\.?|l['’]?\s*essemesse)\b/gi, 'SMS')
    .replace(/\b(?:e[-\s]?mail|courriel|m[eè]l)\b/gi, 'mail')
    .replace(/\b(?:l['’]?\s*applis?|l['’]?\s*app)\b/gi, "l'appli")
    .replace(/\b(?:scan(?:ne)?\s+(?:lait|les?)\s+cran)\b/gi, "scanne l'écran")
    .replace(/\b(?:lis\s+lait\s+cran|lire\s+lait\s+cran)\b/gi, "lis l'écran")
    .replace(/\b(?:lait\s+cran|l['’]?\s*est\s+cran)\b/gi, "l'écran")
    .replace(/\b(?:rapel(?:le)?[-\s]*moi|rappel\s+moi)\b/gi, 'rappelle-moi')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const VARIANT_HISTORY_KEY = 'adrien_phrase_variant_idx_v1';
const lastPickedByBucket = new Map<string, number>();
let variantHistoryLoaded = false;

function ensureVariantHistoryLoaded(): void {
  if (variantHistoryLoaded || typeof window === 'undefined') return;
  variantHistoryLoaded = true;
  try {
    const raw = window.localStorage.getItem(VARIANT_HISTORY_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0) {
        lastPickedByBucket.set(k, v);
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function persistVariantHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: Record<string, number> = {};
    lastPickedByBucket.forEach((value, key) => {
      payload[key] = value;
    });
    window.localStorage.setItem(VARIANT_HISTORY_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function pickLocalVariant(bucket: string, options: string[]): string {
  if (options.length <= 1) return options[0] ?? '';
  ensureVariantHistoryLoaded();
  const prev = lastPickedByBucket.get(bucket);
  let nextIdx = Math.floor(Math.random() * options.length);
  if (prev !== undefined && nextIdx === prev) {
    nextIdx = (nextIdx + 1) % options.length;
  }
  lastPickedByBucket.set(bucket, nextIdx);
  persistVariantHistory();
  return options[nextIdx];
}

function withFirstName(name?: string): string {
  const clean = name?.trim();
  return clean ? ` ${clean}` : '';
}

export type NaturalStatusCategory =
  | 'bonjour'
  | 'bon_apres_midi'
  | 'bonsoir'
  | 'ca_va'
  | 'merci'
  | 'compris'
  | 'annule'
  | 'brouillon_pret'
  | 'rappel_note';

/**
 * Returns a short, natural, non-repeating French phrase for common
 * instant replies and status confirmations.
 */
export function getNaturalStatusReply(
  category: NaturalStatusCategory,
  firstName?: string
): string {
  const nameTag = withFirstName(firstName);
  switch (category) {
    case 'bonjour':
      return pickLocalVariant('greeting_bonjour', [
        `Bonjour${nameTag} ! Comment puis-je t’aider ?`,
        `Bonjour${nameTag}, je t’écoute.`,
        `Hello${nameTag}, on commence par quoi ?`,
        `Bonjour${nameTag}. Dis-moi ce qu’il te faut.`,
      ]);
    case 'bon_apres_midi':
      return pickLocalVariant('greeting_bon_apres_midi', [
        `Bon après-midi${nameTag} ! Comment puis-je t’aider ?`,
        `Bon après-midi${nameTag}, je suis prêt.`,
        `Salut${nameTag}, un coup de main cet après-midi ?`,
      ]);
    case 'bonsoir':
      return pickLocalVariant('greeting_bonsoir', [
        `Bonsoir${nameTag} ! Que puis-je faire pour toi ?`,
        `Bonsoir${nameTag}, besoin d’un coup de main ce soir ?`,
        `Bonsoir${nameTag}, je t’écoute.`,
      ]);
    case 'ca_va':
      return pickLocalVariant('how_are_you', [
        `Très bien, merci${nameTag} ! Et toi ?`,
        `Tout va bien, prêt quand tu veux${nameTag}.`,
        `Impeccable, merci. De quoi as-tu besoin ?`,
        `Ça va bien${nameTag}, merci. On s’occupe de quoi ?`,
      ]);
    case 'merci':
      return pickLocalVariant('thanks', [
        `Avec plaisir${nameTag} !`,
        'De rien, je reste disponible.',
        'Tout le plaisir est pour moi.',
        'Pas de souci !',
      ]);
    case 'compris':
      return pickLocalVariant('ack', [
        'Compris.',
        'C’est noté.',
        'Parfait, je reste prêt.',
        'Entendu.',
      ]);
    case 'annule':
      return pickLocalVariant('cancelled', [
        'C’est annulé.',
        'Annulé. Dis-moi si tu veux reformuler.',
        'Demande stoppée.',
        'OK, j’ai coupé.',
      ]);
    case 'brouillon_pret':
      return pickLocalVariant('draft_status_ready', [
        'Brouillon prêt.',
        'C’est rédigé, tu peux vérifier avant d’envoyer.',
        'Ton brouillon est prêt.',
      ]);
    case 'rappel_note':
      return pickLocalVariant('reminder_saved', [
        'Rappel noté.',
        'C’est enregistré dans tes rappels.',
        'Bien noté.',
        'Rappel ajouté.',
      ]);
  }
}

/**
 * Zero-latency local replies for everyday greetings and short phrases
 * with natural phrasing variation so Adrien never sounds robotic.
 */
export function tryInstantLocalReply(
  rawPrompt: string,
  firstName?: string
): LocalActionMatch | null {
  const normalized = normalizeSpokenFrench(rawPrompt)
    .toLowerCase()
    .replace(/[!?.…,;:"'’()]+/g, ' ')
    .replace(/^adrien\s+/i, '')
    .replace(/\s+adrien$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!normalized || normalized.split(' ').length > 6) {
    return null;
  }

  const nameTag = withFirstName(firstName);

  if (/^(?:bon\s+apr[eè]s\s+midi|bonne\s+apr[eè]s\s+midi|bon\s+aprem|aprem)$/.test(normalized)) {
    return {
      reply: getNaturalStatusReply('bon_apres_midi', firstName),
      isInstantReply: true,
    };
  }

  if (/^(?:bonjour|bjr|hello|coucou|salut|slt|hey|yo|bon\s+jour)$/.test(normalized)) {
    const isFormal = normalized.startsWith('bonjour') || normalized === 'bjr';
    return {
      reply: isFormal
        ? getNaturalStatusReply('bonjour', firstName)
        : pickLocalVariant('greeting_salut', [
            `Salut${nameTag} ! Qu’est-ce que je peux faire pour toi ?`,
            `Hey${nameTag} ! Dis-moi, j’écoute.`,
            `Coucou${nameTag} ! On s’occupe de quoi ?`,
          ]),
      isInstantReply: true,
    };
  }

  if (/^(?:bonsoir|bsr)$/.test(normalized)) {
    return {
      reply: getNaturalStatusReply('bonsoir', firstName),
      isInstantReply: true,
    };
  }

  if (/^(?:ca\s+va|ça\s+va|comment\s+ca\s+va|comment\s+ça\s+va|comment\s+vas\s+tu|tu\s+vas\s+bien)$/.test(normalized)) {
    return {
      reply: getNaturalStatusReply('ca_va', firstName),
      isInstantReply: true,
    };
  }

  if (/^(?:merci|merci\s+beaucoup|merci\s+bien|super\s+merci|top\s+merci|parfait\s+merci|c\s+est\s+gentil)$/.test(normalized)) {
    return {
      reply: getNaturalStatusReply('merci', firstName),
      isInstantReply: true,
    };
  }

  if (/^(?:au\s+revoir|a\s+bientot|à\s+bientôt|a\s+plus|à\s+plus|bye|ciao|bonne\s+soiree|bonne\s+soirée|bonne\s+journee|bonne\s+journée)$/.test(normalized)) {
    return {
      reply: pickLocalVariant('bye', [
        `À très bientôt${nameTag} !`,
        'Bonne suite de journée, je reste dans le coin.',
        `À plus${nameTag} !`,
      ]),
      isInstantReply: true,
    };
  }

  if (/^(?:bonne\s+nuit)$/.test(normalized)) {
    return {
      reply: pickLocalVariant('goodnight', [
        `Bonne nuit${nameTag} !`,
        'À demain, bonne nuit.',
      ]),
      isInstantReply: true,
    };
  }

  if (/^(?:tu\s+es\s+la|tu\s+es\s+là|t\s+es\s+la|t\s+es\s+là|es\s+tu\s+la|allo|allô|adrien|ecoute|écoute)$/.test(normalized)) {
    return {
      reply: pickLocalVariant('here', [
        `Oui${nameTag}, je t’écoute.`,
        'Bien là. Dis-moi.',
        `Présent${nameTag}, que veux-tu faire ?`,
      ]),
      isInstantReply: true,
    };
  }

  if (/^(?:ok|okay|d\s+accord|compris|parfait|c\s+est\s+bon|super|top|nickel)$/.test(normalized)) {
    return {
      reply: getNaturalStatusReply('compris', firstName),
      isInstantReply: true,
    };
  }

  if (/^(?:annule|annuler|stop|arr[eê]te|laisser?\s+tomber|laisse\s+tomber|c\s+est\s+annul[eé])$/.test(normalized)) {
    return {
      reply: getNaturalStatusReply('annule', firstName),
      isInstantReply: true,
    };
  }

  return null;
}

function isVaguePlaceholder(value: string): boolean {
  const cleaned = value
    .toLowerCase()
    .replace(/[.!?]+$/g, '')
    .trim();
  if (!cleaned) return true;
  return /^(?:quelqu['’]?un|un contact|une personne|mon contact|une appli|une application|l['’]?appli|quelque chose|un truc|ça|ca|le|la|lui|elle)$/i.test(
    cleaned
  );
}

function extractPhoneDigitsFromText(text: string): string | undefined {
  const match = text.match(/(?:\+?\d[\d\s().-]{5,}\d)/);
  if (!match) return undefined;
  const sanitized = sanitizePhoneForUri(match[0]);
  return sanitized.replace(/\D/g, '').length >= 6 ? match[0].trim() : undefined;
}

function resolveRecipientLocally(
  rawRecipient: string,
  contacts: SavedContact[],
  contactsAllowed: boolean
): { recipient: string; phone?: string } {
  const cleaned = rawRecipient
    .replace(/^(?:[àa]|pour|au|chez)\s+/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
  const inlinePhone = extractPhoneDigitsFromText(cleaned);
  if (inlinePhone) {
    return { recipient: cleaned, phone: inlinePhone };
  }
  if (contactsAllowed) {
    const matched = findContactByName(contacts, cleaned);
    if (matched) {
      return { recipient: matched.name, phone: matched.phone };
    }
  }
  return { recipient: cleaned };
}

const KNOWN_APPS: Array<{
  id: DraftTargetApp;
  label: string;
  regex: RegExp;
}> = [
  { id: 'whatsapp', label: 'WhatsApp', regex: /\bwhatsapp\b/i },
  { id: 'telegram', label: 'Telegram', regex: /\btelegram\b/i },
  { id: 'mail', label: 'Mail', regex: /\b(?:gmail|mail|emails?|e-mails?|courriel)\b/i },
  { id: 'sms', label: 'SMS', regex: /\b(?:sms|texto)\b/i },
  { id: 'instagram', label: 'Instagram', regex: /\b(?:instagram|insta)\b/i },
  { id: 'signal', label: 'Signal', regex: /\bsignal\b/i },
  { id: 'messenger', label: 'Messenger', regex: /\bmessenger\b/i },
];

function detectTargetApp(text: string): {
  id: DraftTargetApp;
  label: string;
  explicit: boolean;
} | null {
  for (const app of KNOWN_APPS) {
    if (app.regex.test(text)) {
      return { id: app.id, label: app.label, explicit: true };
    }
  }
  return null;
}

function cleanMessageBody(raw: string): string {
  const trimmed = raw
    .replace(/^[:;,–—-]+\s*/, '')
    .replace(/^(?:et\s+)?(?:dis[-\s]+lui|pour\s+lui\s+dire|en\s+lui\s+disant|message\s*[:,-]?|texte\s*[:,-]?)\s*(?:que\s+|qu['’])?/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function splitRecipientAndMessage(rest: string): {
  rawRecipient: string;
  messageBody: string;
} {
  // Remove trailing "sur <app>" if still attached
  const cleaned = rest.trim().replace(/[.!?]+$/, '').trim();

  // 1. Spoken lead-in: "ma mère, dis-lui que je rentre à 7h" / "Paul pour lui dire que..."
  const spokenSplit = cleaned.match(
    /^(.+?)(?:,|\s+)+(?:et\s+)?(?:dis[-\s]+lui|pour\s+lui\s+dire|en\s+lui\s+disant|pour\s+dire)\s+(?:que\s+|qu['’])?(.+)$/i
  );
  if (spokenSplit) {
    return {
      rawRecipient: spokenSplit[1].trim(),
      messageBody: cleanMessageBody(spokenSplit[2]),
    };
  }

  // 2. Explicit punctuation separator: "Maman : je rentre" / "Paul - j'arrive"
  const punctSplit = cleaned.match(/^([^:;,–—-]+?)\s*[:;,–—-]\s*(.+)$/);
  if (punctSplit) {
    return {
      rawRecipient: punctSplit[1].trim(),
      messageBody: cleanMessageBody(punctSplit[2]),
    };
  }

  return { rawRecipient: cleaned, messageBody: '' };
}

function formatDraftPrompt(
  recipient: string,
  appLabel: string,
  messageBody: string
): string {
  if (messageBody) {
    return pickLocalVariant('draft_ready', [
      `Brouillon prêt pour ${recipient} sur ${appLabel} : ${messageBody}`,
      `C’est prêt — écris à ${recipient} sur ${appLabel} : ${messageBody}`,
      `Message préparé pour ${recipient} (${appLabel}) : ${messageBody}`,
    ]);
  }
  return pickLocalVariant('draft_empty', [
    `Brouillon ${appLabel} prêt pour ${recipient} : ajoute juste ton texte.`,
    `Écris à ${recipient} sur ${appLabel} — complète avant d’envoyer.`,
  ]);
}

function parseMultiAppMessagingIntent(
  withoutWake: string,
  contacts: SavedContact[],
  contactsAllowed: boolean
): LocalActionMatch | null {
  const isQuestion = /^(?:pourquoi|comment|quand|o[uù]|est-ce\s+que|combien|qui\s+est|c['’]?est\s+quoi|qu['’]?est-ce\s+que)\b/i.test(
    withoutWake
  );
  if (isQuestion) return null;

  // Detect optional leading "ouvre <app> et ..."
  let leadingApp: { id: DraftTargetApp; label: string; explicit: boolean } | null = null;
  let working = withoutWake.trim();

  const openAndDoMatch = working.match(
    /^(?:ouvre|ouvrir|lance|lancer)\s+(?:l['’]?\s*(?:appli|application)\s+)?([a-zA-ZÀ-ÿ0-9]+)\s+(?:et|puis)\s+(.+)$/i
  );
  if (openAndDoMatch) {
    const appPart = openAndDoMatch[1].trim();
    const actionPart = openAndDoMatch[2].trim();
    leadingApp =
      detectTargetApp(appPart) ?? {
        id: 'autre',
        label: appPart.charAt(0).toUpperCase() + appPart.slice(1),
        explicit: true,
      };
    working = actionPart;
  }

  // Detect WhatsApp call separately: "appelle Maman sur WhatsApp"
  const waCallMatch = working.match(
    /^(?:appelle|appeler|t[eé]l[eé]phone(?:\s+[àa])?)\s+(.+?)\s+(?:sur|via|par)\s+whatsapp[.!?]*$/i
  );
  if (waCallMatch) {
    const rawTarget = waCallMatch[1].trim();
    if (isVaguePlaceholder(rawTarget)) {
      return {
        reply: 'Qui veux-tu appeler sur WhatsApp ?',
        needsClarification: true,
        intentAction: 'appel',
        targetApp: 'whatsapp',
        targetAppLabel: 'WhatsApp',
      };
    }
    const { recipient, phone } = resolveRecipientLocally(
      rawTarget,
      contacts,
      contactsAllowed
    );
    return {
      reply: phone
        ? `Appel WhatsApp prêt pour ${recipient}.`
        : `Contact « ${recipient} » introuvable. Indique son numéro ou ouvre Contacts.`,
      needsClarification: !phone,
      missingContact: !phone,
      intentAction: 'whatsapp',
      targetApp: 'whatsapp',
      targetAppLabel: 'WhatsApp',
      recipient,
      draftMessage: '',
      card: {
        id: makeCardId(),
        actionType: 'whatsapp',
        title: `WhatsApp à ${recipient}`,
        status: 'pending',
        recipient,
        phone,
        messageBody: '',
      },
    };
  }

  // Detect messaging action verb (write/send/prepare/tell/message/mail/sms/whatsapp/telegram)
  const messagingVerbMatch = working.match(
    /^(?:(?:envoie|envoyer|[eé]cris|[eé]crire|pr[eé]pare|pr[eé]parer|dis|dire|parle|parler|contacte|contacter|fais|faire|r[eé]dige|r[eé]diger)\s+(?:un\s+)?(?:(?:petit|nouveau)\s+)?(?:message|texto|sms|whatsapp|telegram|mail|e-mail|email|courriel)?\s*|whatsapp\s+|telegram\s+|sms\s+|mail\s+)/i
  );
  const hasExplicitApp = Boolean(leadingApp || detectTargetApp(working));

  if (!messagingVerbMatch && !hasExplicitApp) {
    return null;
  }

  // Ensure a standalone app mention without an action verb isn't hijacked
  if (!messagingVerbMatch) {
    const onlyApp = KNOWN_APPS.some((app) =>
      new RegExp(`^(?:${app.regex.source})\\s+(?:[àa]|pour)\\s+.+`, 'i').test(
        working.replace(/\b(?:gmail|mail|emails?|e-mails?|courriel|sms|texto|whatsapp|telegram|instagram|insta|signal|messenger)\b/i, (m) => m)
      )
    );
    if (!onlyApp) return null;
  }

  // Exclude obvious general writing prompts with no app & no recipient ("écris un poème", "écris une histoire")
  if (
    !hasExplicitApp &&
    !leadingApp &&
    /^(?:[eé]cris|[eé]crire|r[eé]dige|r[eé]diger)\s+(?:un|une|le|la|des|mon|ma)\s+(?!message|texto|sms|mail|e-mail|email|courriel)/i.test(
      working
    )
  ) {
    return null;
  }

  // Extract explicit app from anywhere in the phrasing (before or after recipient)
  const detectedApp = leadingApp ?? detectTargetApp(working);

  // Pull out "sur <autre appli>" if not a known app yet
  let customApp: { id: DraftTargetApp; label: string; explicit: boolean } | null =
    null;
  if (!detectedApp) {
    const otherAppMatch = working.match(
      /\s+(?:sur|via|par|dans)\s+([a-zA-ZÀ-ÿ][a-zA-ZÀ-ÿ0-9_-]{2,20})(?=\s*[,:;-]|\s+dis|\s+pour\s+lui|$)/i
    );
    if (
      otherAppMatch &&
      !/^(?:le|la|les|mon|ma|mes|un|une|ce|cette|demain|ce\s+soir|l['’]?[eé]cole|la\s+route)$/i.test(
        otherAppMatch[1]
      )
    ) {
      const label =
        otherAppMatch[1].charAt(0).toUpperCase() + otherAppMatch[1].slice(1);
      customApp = { id: 'autre', label, explicit: true };
    }
  }

  const chosenApp = detectedApp ?? customApp;
  const appUnspecified = !chosenApp;
  const targetApp: DraftTargetApp = chosenApp?.id ?? 'sms';
  const targetAppLabel = chosenApp?.label ?? 'SMS';

  // Extract message clause if present BEFORE stripping app name, so "dis-lui que..." keeps exact wording
  let stripped = working;
  // Remove leading verb + optional channel noun
  stripped = stripped
    .replace(
      /^(?:(?:envoie|envoyer|[eé]cris|[eé]crire|pr[eé]pare|pr[eé]parer|dis|dire|parle|parler|contacte|contacter|fais|faire|r[eé]dige|r[eé]diger)\s+)(?:(?:un|une|le|la)\s+)?(?:(?:petit|nouveau)\s+)?(?:(?:message|texto|sms|whatsapp|telegram|mail|e-mail|email|courriel)\s+)?/i,
      ''
    )
    .trim();

  // Remove leading channel token ("whatsapp à maman", "telegram maman")
  stripped = stripped
    .replace(
      /^(?:(?:sur|via|par|dans)\s+)?(?:whatsapp|telegram|sms|texto|mail|e-mail|email|courriel|instagram|insta|signal|messenger)\s*/i,
      ''
    )
    .trim();

  // Handle "sur <app>" placed between recipient and message (e.g. "à ma mère sur WhatsApp, dis-lui que...")
  const inlineSurSplit = stripped.match(
    /^(.+?)\s+(?:sur|via|par|dans)\s+(?:whatsapp|telegram|sms|texto|mail|e-mail|email|courriel|instagram|insta|signal|messenger|[a-zA-ZÀ-ÿ][a-zA-ZÀ-ÿ0-9_-]{2,20})([\s,:;–—-]*.*)$/i
  );

  let rawRecipient = '';
  let messageBody = '';

  if (inlineSurSplit && (chosenApp?.explicit ?? false)) {
    rawRecipient = inlineSurSplit[1].trim();
    const afterApp = inlineSurSplit[2].trim();
    messageBody = cleanMessageBody(afterApp);
  } else {
    // Also strip trailing "sur <app>" if no message followed it
    const withoutTrailingApp = stripped
      .replace(
        /\s+(?:sur|via|par|dans)\s+(?:whatsapp|telegram|sms|texto|mail|e-mail|email|courriel|instagram|insta|signal|messenger)\b/gi,
        ''
      )
      .trim();
    const split = splitRecipientAndMessage(withoutTrailingApp);
    rawRecipient = split.rawRecipient;
    messageBody = split.messageBody;
  }

  // Strip stray leading prepositions on recipient ("à ma mère", "pour Paul")
  rawRecipient = rawRecipient
    .replace(/^(?:[àa]|pour|au|chez)\s+/i, '')
    .replace(/[.!?]+$/, '')
    .trim();

  // Check if message ended up inside a bare request with no recipient
  if (!rawRecipient || isVaguePlaceholder(rawRecipient)) {
    return {
      reply: `À qui veux-tu écrire sur ${targetAppLabel} ?`,
      needsClarification: true,
      intentAction: targetApp === 'whatsapp' ? 'whatsapp' : 'message',
      targetApp,
      targetAppLabel,
      appUnspecified,
      draftMessage: messageBody,
    };
  }

  // Skip overly long non-recipient strings without explicit app (avoid hijacking prose)
  if (appUnspecified && rawRecipient.split(/\s+/).length > 4) {
    return null;
  }

  const { recipient, phone } = resolveRecipientLocally(
    rawRecipient,
    contacts,
    contactsAllowed
  );

  const cardActionType =
    targetApp === 'whatsapp'
      ? 'whatsapp'
      : targetApp === 'sms' || targetApp === 'autre' || targetApp === 'telegram' || targetApp === 'mail' || targetApp === 'instagram' || targetApp === 'signal' || targetApp === 'messenger'
        ? 'message'
        : 'message';

  const draftCard: ActionCardData = {
    id: makeCardId(),
    actionType: cardActionType,
    title: `Écris à ${recipient} sur ${targetAppLabel}`,
    status: 'pending',
    recipient,
    phone,
    messageBody,
    appName: targetAppLabel,
  };

  const draftSentence = formatDraftPrompt(recipient, targetAppLabel, messageBody);
  const channelHint = appUnspecified
    ? ' Canal non précisé : SMS proposé (ou choisis WhatsApp, Telegram, Mail).'
    : '';
  const contactHint = !phone && targetApp !== 'mail'
    ? ' Contact absent : saisis un numéro ou choisis-le dans Contacts.'
    : '';

  return {
    reply: `${draftSentence}${channelHint}${contactHint}`.trim(),
    needsClarification: !phone || !messageBody,
    missingContact: !phone && targetApp !== 'mail',
    needsMessageBody: !messageBody,
    intentAction: targetApp === 'whatsapp' ? 'whatsapp' : 'message',
    targetApp,
    targetAppLabel,
    appUnspecified,
    recipient,
    draftMessage: messageBody,
    card: draftCard,
  };
}

/**
 * Resolves instant local greetings, natural multi-app message drafts, open-app links,
 * phone calls, and reminders completely locally with zero network latency.
 */
export function tryBuildLocalAction(
  rawPrompt: string,
  contacts: SavedContact[],
  contactsAllowed: boolean,
  firstName?: string
): LocalActionMatch | null {
  const prompt = normalizeSpokenFrench(rawPrompt);
  if (!prompt) return null;

  // 0. Zero-latency greetings & short phrases
  const instant = tryInstantLocalReply(prompt, firstName);
  if (instant) return instant;

  // Strip optional leading "Adrien,"
  const withoutWake = prompt.replace(/^adrien\s*[,:]?\s*/i, '').trim();
  if (!withoutWake) return null;

  // 1. Natural multi-app messaging drafts FIRST (catches "ouvre WhatsApp et écris à ma mère")
  const multiAppDraft = parseMultiAppMessagingIntent(
    withoutWake,
    contacts,
    contactsAllowed
  );
  if (multiAppDraft) return multiAppDraft;

  // 2. Open app: "Ouvre l'appli Maps", "Ouvrir WhatsApp", "Lance Spotify"
  const bareOpenApp = withoutWake.match(
    /^(?:ouvre|ouvrir|lance|lancer)(?:\s+l['’]?\s*(?:appli|application))?[.!?]*$/i
  );
  if (bareOpenApp) {
    return {
      reply: 'Quelle application souhaitez-vous ouvrir ?',
      needsClarification: true,
    };
  }

  const openAppMatch = withoutWake.match(
    /^(?:ouvre|ouvrir|lance|lancer)\s+(?:l['’]?\s*(?:appli|application)\s+)?(.+)$/i
  );
  if (openAppMatch) {
    const rawApp = openAppMatch[1].trim().replace(/[.!?]+$/, '').trim();
    if (isVaguePlaceholder(rawApp)) {
      return {
        reply: 'Quelle application souhaitez-vous ouvrir ?',
        needsClarification: true,
      };
    }
    if (rawApp.length <= 60) {
      const resolved = resolveAppLink(rawApp);
      return {
        reply: `Voici le raccourci vers ${resolved.label}.`,
        card: {
          id: makeCardId(),
          actionType: 'ouvrir_appli',
          title: `Ouvrir ${resolved.label}`,
          status: 'pending',
          appName: resolved.label,
          appUrl: resolved.url,
        },
      };
    }
  }

  // 3. Call / Dial: "Appelle Maman", "Compose le 06 12 34 56 78", "Téléphone à Paul"
  const bareCall = withoutWake.match(
    /^(?:appelle|appeler|compose|composer|t[eé]l[eé]phone(?:\s+[àa])?)(?:\s+(?:le|au))?[.!?]*$/i
  );
  if (bareCall) {
    return {
      reply: 'Qui souhaitez-vous appeler ?',
      needsClarification: true,
      intentAction: 'appel',
    };
  }

  const callMatch = withoutWake.match(
    /^(?:appelle|appeler|compose|composer|t[eé]l[eé]phone(?:\s+[àa])?)\s+(?:le\s+|au\s+)?(.+)$/i
  );
  if (callMatch && !/\bwhatsapp\b/i.test(withoutWake)) {
    const target = callMatch[1].trim().replace(/[.!?]+$/, '').trim();
    if (isVaguePlaceholder(target)) {
      return {
        reply: 'Qui souhaitez-vous appeler ?',
        needsClarification: true,
        intentAction: 'appel',
      };
    }
    if (target.length <= 80) {
      const { recipient, phone } = resolveRecipientLocally(
        target,
        contacts,
        contactsAllowed
      );
      return {
        reply: phone
          ? `Appel prêt pour ${recipient}.`
          : `Contact « ${recipient} » introuvable. Indiquez son numéro ou ouvrez Contacts.`,
        needsClarification: !phone,
        missingContact: !phone,
        intentAction: 'appel',
        recipient,
        card: phone
          ? {
              id: makeCardId(),
              actionType: 'appel',
              title: `Appeler ${recipient}`,
              status: 'pending',
              recipient,
              phone,
            }
          : undefined,
      };
    }
  }

  // 4. Reminder: "Rappelle-moi de/d' [tâche] [à <heure>]"
  const bareReminder = withoutWake.match(
    /^(?:rappelle-moi|rappeler)(?:\s+(?:de|d['’]|que))?[.!?]*$/i
  );
  if (bareReminder) {
    return {
      reply: 'Que souhaitez-vous que je vous rappelle ?',
      needsClarification: true,
    };
  }

  const reminderMatch = withoutWake.match(
    /^(?:rappelle-moi|rappeler)\s+(?:de\s+|d['’]\s*|qu['’]?\s*)?(.+)$/i
  );
  if (reminderMatch) {
    const rawBody = reminderMatch[1].trim().replace(/[.!?]+$/, '').trim();
    if (isVaguePlaceholder(rawBody)) {
      return {
        reply: 'Que souhaitez-vous que je vous rappelle ?',
        needsClarification: true,
      };
    }
    const timeMatch = rawBody.match(
      /\s+(?:[àa]\s+\d{1,2}h(?:\d{2})?|demain(?:\s+[àa]\s+\d{1,2}h(?:\d{2})?)?|ce\s+soir|cet\s+apr[eè]s-midi|ce\s+matin)$/i
    );
    const reminderTime = timeMatch ? timeMatch[0].trim() : 'Rappel local';
    const reminderText = timeMatch
      ? rawBody.slice(0, rawBody.length - timeMatch[0].length).trim()
      : rawBody;
    if (!reminderText) {
      return {
        reply: 'Que souhaitez-vous que je vous rappelle ?',
        needsClarification: true,
      };
    }
    return {
      reply: pickLocalVariant('reminder_draft_ready', [
        'Rappel noté, prêt à enregistrer.',
        'C’est prêt à ajouter à tes rappels.',
        'Rappel préparé.',
      ]),
      card: {
        id: makeCardId(),
        actionType: 'rappel',
        title: reminderText,
        status: 'pending',
        reminderText,
        reminderTime,
      },
    };
  }

  return null;
}
