import type { SavedContact } from '../types.ts';
import {
  type LocalActionMatch,
  normalizeSpokenFrench,
  tryBuildLocalAction,
  tryInstantLocalReply,
} from './localActions.ts';

export type BubbleIntentKind =
  | 'instant_reply'
  | 'screen_scan'
  | 'local_action'
  | 'ai_chat';

export interface BubbleRoutedIntent {
  kind: BubbleIntentKind;
  statusLabel: string;
  normalizedPrompt: string;
  localMatch?: LocalActionMatch;
}

const SCREEN_SCAN_REGEX =
  /(?:\bscan(?:ner?|s|ne|nez)?\b|\b[eé]crans?\b|lis(?:\s+ce\s+qui\s+est)?\s+[àa]\s+l['’]?[eé]cran|lire\s+l['’]?[eé]cran|explique(?:r)?\s+(?:cet|ce|l['’])?\s*[eé]cran|analyse(?:r)?\s+(?:mon|cet|l['’])?\s*[eé]cran|identifie(?:r)?\s+(?:ce\s+qui\s+est\s+[àa]\s+)?l['’]?[eé]cran|qu['’]?y\s+a-t-il\s+[àa]\s+l['’]?[eé]cran|c['’]?est\s+quoi\s+(?:ce\s+film|cette\s+s[eé]rie|cette\s+vid[eé]o|ce\s+son|cette\s+musique))/i;

export function routeBubbleIntent(
  rawPrompt: string,
  contacts: SavedContact[],
  contactsAllowed: boolean,
  firstName?: string
): BubbleRoutedIntent {
  const normalizedPrompt = normalizeSpokenFrench(rawPrompt);

  // 1. Instant local replies (zero latency, no spinner, no network)
  const instant = tryInstantLocalReply(normalizedPrompt, firstName);
  if (instant) {
    return {
      kind: 'instant_reply',
      statusLabel: '',
      normalizedPrompt,
      localMatch: instant,
    };
  }

  // 2. Explicit screen scan intent
  if (SCREEN_SCAN_REGEX.test(normalizedPrompt)) {
    return {
      kind: 'screen_scan',
      statusLabel: 'Analyse…',
      normalizedPrompt,
    };
  }

  // 3. Natural multi-app draft & device actions
  const localMatch = tryBuildLocalAction(
    normalizedPrompt,
    contacts,
    contactsAllowed,
    firstName
  );
  if (localMatch) {
    return {
      kind: 'local_action',
      statusLabel: localMatch.needsClarification
        ? 'Brouillon…'
        : 'Préparation…',
      normalizedPrompt,
      localMatch,
    };
  }

  // 4. General knowledge, science, history, definitions & translations
  return {
    kind: 'ai_chat',
    statusLabel: 'Réponse…',
    normalizedPrompt,
  };
}
