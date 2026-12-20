import {
  Bell,
  Check,
  Copy,
  ExternalLink,
  Globe,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  ScanSearch,
  StickyNote,
  UserPlus,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ActionCardData, PermissionsState } from '../types.ts';
import {
  buildActionHref,
  buildWhatsAppDraftUrl,
  copyTextSafely,
  formatPhoneForWhatsApp,
  getActionTypeLabel,
  resolveAppLink,
} from '../utils/actions.ts';

interface ActionCardProps {
  card: ActionCardData;
  permissions: PermissionsState;
  onUpdate: (updated: ActionCardData) => void;
  onValidate: (card: ActionCardData) => void;
  onSaveContact?: (name: string, phone: string) => void;
  onOpenContacts?: () => void;
  onOpenPermissions?: () => void;
}

export function ActionCard({
  card,
  permissions,
  onUpdate,
  onValidate,
  onSaveContact,
  onOpenContacts,
  onOpenPermissions,
}: ActionCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState<ActionCardData>(card);
  const phoneInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(card);
  }, [card]);

  const isValidated = card.status === 'validated';
  const builtLink = buildActionHref(card);
  // On iPhone Safari, always provide a direct working link for WhatsApp/SMS/Mail drafts
  // even if the contact phone number is not yet registered.
  const href =
    builtLink.href ??
    (card.actionType === 'whatsapp'
      ? buildWhatsAppDraftUrl(card.phone, card.messageBody)
      : null);
  const isExternalWeb =
    builtLink.href !== null
      ? builtLink.isExternalWeb
      : card.actionType === 'whatsapp';

  const isAppBlockedByPermission =
    (card.actionType === 'ouvrir_appli' || card.actionType === 'whatsapp') &&
    permissions.appsAccessibility === 'denied';

  const isPhoneSmsBlockedByPermission =
    (card.actionType === 'message' || card.actionType === 'appel') &&
    permissions.phoneSms === 'denied';

  const isBlockedByPermission =
    isAppBlockedByPermission || isPhoneSmsBlockedByPermission;

  const handleOpenEdit = (focusPhone = false) => {
    setDraft(card);
    setIsEditing(true);
    if (focusPhone) {
      setTimeout(() => phoneInputRef.current?.focus(), 40);
    }
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned: ActionCardData = {
      ...draft,
      title: draft.title.trim() || card.title,
      recipient: draft.recipient?.trim() || undefined,
      phone: draft.phone?.trim() || undefined,
      messageBody: draft.messageBody?.trim() || undefined,
      reminderText: draft.reminderText?.trim() || undefined,
      reminderTime: draft.reminderTime?.trim() || undefined,
      appName: draft.appName?.trim() || undefined,
      appUrl: draft.appUrl?.trim() || undefined,
      identifiedTitle: draft.identifiedTitle?.trim() || undefined,
      mediaKind: draft.mediaKind?.trim() || undefined,
      summary: draft.summary?.trim() || undefined,
      searchQuery: draft.searchQuery?.trim() || undefined,
      status: 'pending',
    };

    if (
      cleaned.recipient &&
      cleaned.phone &&
      onSaveContact &&
      permissions.contacts !== 'denied'
    ) {
      onSaveContact(cleaned.recipient, cleaned.phone);
    }

    onUpdate(cleaned);
    setIsEditing(false);
  };

  const handleCopyMessage = async () => {
    const textToCopy =
      card.messageBody ||
      card.identifiedTitle ||
      card.reminderText ||
      card.title;
    if (!textToCopy) return;
    const ok = await copyTextSafely(textToCopy);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const renderCategoryIcon = () => {
    const iconClass = 'w-4 h-4 text-[#5B6472] dark:text-[#9CA3AF] shrink-0';
    switch (card.actionType) {
      case 'whatsapp':
        return (
          <MessageCircle
            className="w-4 h-4 text-[#15803D] dark:text-[#4ADE80] shrink-0"
            aria-hidden="true"
          />
        );
      case 'message':
        return <MessageSquare className={iconClass} aria-hidden="true" />;
      case 'appel':
        return <Phone className={iconClass} aria-hidden="true" />;
      case 'rappel':
        return <Bell className={iconClass} aria-hidden="true" />;
      case 'ouvrir_appli':
        return <ExternalLink className={iconClass} aria-hidden="true" />;
      case 'identifier':
        return (
          <ScanSearch
            className="w-4 h-4 text-[var(--accent-text)] shrink-0"
            aria-hidden="true"
          />
        );
      case 'note':
        return <StickyNote className={iconClass} aria-hidden="true" />;
    }
  };

  const resolvedApp =
    card.actionType === 'ouvrir_appli'
      ? resolveAppLink(card.appName, card.appUrl)
      : null;

  const metadataParts: string[] = [getActionTypeLabel(card.actionType)];
  if (
    (card.actionType === 'message' ||
      card.actionType === 'whatsapp' ||
      card.actionType === 'appel') &&
    card.recipient
  ) {
    metadataParts.push(card.recipient);
  } else if (card.actionType === 'rappel' && card.reminderTime) {
    metadataParts.push(card.reminderTime);
  } else if (card.actionType === 'ouvrir_appli' && resolvedApp) {
    metadataParts.push(resolvedApp.label);
  } else if (card.actionType === 'identifier' && card.mediaKind) {
    metadataParts.push(card.mediaKind);
  }

  const waDigits =
    card.actionType === 'whatsapp' ? formatPhoneForWhatsApp(card.phone) : '';

  const identifierTitle = card.identifiedTitle || card.title;
  const identifierWebUrl = `https://www.google.com/search?q=${encodeURIComponent(
    card.searchQuery || identifierTitle
  )}`;
  const identifierAppUrl =
    card.appUrl && /^https?:\/\//i.test(card.appUrl)
      ? card.appUrl
      : `https://www.youtube.com/results?search_query=${encodeURIComponent(
          identifierTitle
        )}`;
  const identifierAppLabel = card.appName || 'YouTube';

  const inputClass =
    'w-full min-h-[44px] px-3 rounded-xl border border-[#D1D5DB] dark:border-[#2A3142] bg-[#F9FAFB] dark:bg-[#1B202C] text-sm text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:border-[var(--accent)] focus:bg-white dark:focus:bg-[#131720]';

  return (
    <div className="glass-card animate-card-enter bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] rounded-2xl p-4 shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
      <div className="flex items-center justify-between gap-3 mb-2.5">
        <div className="flex items-center gap-2 min-w-0 text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF]">
          {renderCategoryIcon()}
          <span className="truncate">{metadataParts.join(' · ')}</span>
        </div>

        {isValidated && (
          <div className="flex items-center gap-1 text-xs font-semibold text-[#15803D] dark:text-[#4ADE80] shrink-0 whitespace-nowrap">
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Validé</span>
          </div>
        )}
      </div>

      {isEditing ? (
        <form onSubmit={handleSaveEdit} className="space-y-3">
          {(card.actionType === 'message' ||
            card.actionType === 'whatsapp' ||
            card.actionType === 'appel') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                  Destinataire
                </label>
                <input
                  type="text"
                  value={draft.recipient ?? ''}
                  onChange={(e) => setDraft({ ...draft, recipient: e.target.value })}
                  placeholder="Ex. : Maman"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                  Numéro WhatsApp / téléphone
                </label>
                <input
                  ref={phoneInputRef}
                  type="tel"
                  value={draft.phone ?? ''}
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                  placeholder="Ex. : +33 6 12 34 56 78"
                  className={`${inputClass} tabular-nums`}
                />
              </div>
            </div>
          )}

          {(card.actionType === 'message' || card.actionType === 'whatsapp') && (
            <div>
              <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                Contenu du message
              </label>
              <textarea
                rows={3}
                value={draft.messageBody ?? ''}
                onChange={(e) => setDraft({ ...draft, messageBody: e.target.value })}
                placeholder="Votre message..."
                className="w-full px-3 py-2.5 rounded-xl border border-[#D1D5DB] dark:border-[#2A3142] bg-[#F9FAFB] dark:bg-[#1B202C] text-[15px] leading-relaxed text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:border-[var(--accent)] focus:bg-white dark:focus:bg-[#131720] resize-none"
              />
            </div>
          )}

          {card.actionType === 'rappel' && (
            <div className="space-y-2.5">
              <div>
                <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                  Rappel
                </label>
                <input
                  type="text"
                  value={draft.reminderText ?? ''}
                  onChange={(e) => setDraft({ ...draft, reminderText: e.target.value })}
                  placeholder="Ex. : Acheter du pain"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                  Moment prévu
                </label>
                <input
                  type="text"
                  value={draft.reminderTime ?? ''}
                  onChange={(e) => setDraft({ ...draft, reminderTime: e.target.value })}
                  placeholder="Ex. : Aujourd'hui à 18h00"
                  className={inputClass}
                />
              </div>
            </div>
          )}

          {card.actionType === 'ouvrir_appli' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                  Application
                </label>
                <input
                  type="text"
                  value={draft.appName ?? ''}
                  onChange={(e) => setDraft({ ...draft, appName: e.target.value })}
                  placeholder="Ex. : WhatsApp"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                  Lien (optionnel)
                </label>
                <input
                  type="url"
                  value={draft.appUrl ?? ''}
                  onChange={(e) => setDraft({ ...draft, appUrl: e.target.value })}
                  placeholder="https://..."
                  className={inputClass}
                />
              </div>
            </div>
          )}

          {card.actionType === 'identifier' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                    Titre identifié
                  </label>
                  <input
                    type="text"
                    value={draft.identifiedTitle ?? draft.title}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        identifiedTitle: e.target.value,
                        searchQuery: e.target.value,
                      })
                    }
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                    Type (Film, Série, Extrait…)
                  </label>
                  <input
                    type="text"
                    value={draft.mediaKind ?? ''}
                    onChange={(e) => setDraft({ ...draft, mediaKind: e.target.value })}
                    className={inputClass}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                  Résumé
                </label>
                <textarea
                  rows={2}
                  value={draft.summary ?? ''}
                  onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#D1D5DB] dark:border-[#2A3142] bg-[#F9FAFB] dark:bg-[#1B202C] text-sm text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:border-[var(--accent)] focus:bg-white dark:focus:bg-[#131720] resize-none"
                />
              </div>
            </div>
          )}

          {card.actionType === 'note' && (
            <div>
              <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                Contenu
              </label>
              <textarea
                rows={2}
                value={draft.messageBody ?? draft.reminderText ?? draft.title}
                onChange={(e) =>
                  setDraft({ ...draft, messageBody: e.target.value, title: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-[#D1D5DB] dark:border-[#2A3142] bg-[#F9FAFB] dark:bg-[#1B202C] text-[15px] text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:border-[var(--accent)] focus:bg-white dark:focus:bg-[#131720] resize-none"
              />
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Enregistrer
            </button>
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="min-h-[44px] px-4 py-2 bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-sm font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Annuler
            </button>
          </div>
        </form>
      ) : (
        <>
          {(card.actionType === 'message' || card.actionType === 'whatsapp') && (
            <div className="space-y-2">
              <div className="bg-[#F7F8FA] dark:bg-[#1B202C] rounded-xl px-3.5 py-3 text-[15px] leading-relaxed text-[#111827] dark:text-[#F3F4F6]">
                {card.messageBody || 'Aucun texte préparé.'}
              </div>

              {card.phone ? (
                <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] tabular-nums">
                  {card.actionType === 'whatsapp'
                    ? `WhatsApp : ${card.phone} · wa.me/${waDigits}`
                    : `Numéro : ${card.phone}`}
                </p>
              ) : (
                card.actionType === 'whatsapp' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-[#92400E] dark:text-[#FDE68A]">
                    <span>
                      {permissions.contacts === 'denied'
                        ? 'Accès aux Contacts refusé dans Autorisations.'
                        : `Contact « ${card.recipient || 'inconnu'} » sans numéro enregistré.`}
                    </span>
                    {permissions.contacts === 'denied' && onOpenPermissions ? (
                      <button
                        type="button"
                        onClick={onOpenPermissions}
                        className="font-medium text-[var(--accent-text)] underline cursor-pointer"
                      >
                        Ouvrir Autorisations
                      </button>
                    ) : (
                      onOpenContacts && (
                        <button
                          type="button"
                          onClick={onOpenContacts}
                          className="inline-flex items-center gap-1 font-medium text-[var(--accent-text)] hover:underline cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Mes contacts</span>
                        </button>
                      )
                    )}
                  </div>
                )
              )}
            </div>
          )}

          {card.actionType === 'appel' && (
            <div className="space-y-1">
              <p className="text-base font-semibold text-[#111827] dark:text-[#F3F4F6]">
                {card.recipient || card.title}
              </p>
              {card.phone ? (
                <p className="text-sm text-[#5B6472] dark:text-[#9CA3AF] tabular-nums">
                  {card.phone}
                </p>
              ) : (
                <p className="text-sm text-[#5B6472] dark:text-[#9CA3AF]">
                  {permissions.contacts === 'denied'
                    ? 'Accès aux Contacts refusé — renseignez un numéro manuellement.'
                    : 'Numéro non renseigné — touchez Modifier pour l’ajouter.'}
                </p>
              )}
            </div>
          )}

          {card.actionType === 'rappel' && (
            <div className="space-y-1">
              <p className="text-base font-semibold text-[#111827] dark:text-[#F3F4F6]">
                {card.reminderText || card.title}
              </p>
              <p className="text-sm text-[#5B6472] dark:text-[#9CA3AF] tabular-nums">
                {card.reminderTime || 'Rappel local'}
              </p>
            </div>
          )}

          {card.actionType === 'ouvrir_appli' && resolvedApp && (
            <div className="space-y-1">
              <p className="text-base font-semibold text-[#111827] dark:text-[#F3F4F6]">
                {resolvedApp.label}
              </p>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] truncate">
                {resolvedApp.url}
              </p>
            </div>
          )}

          {card.actionType === 'identifier' && (
            <div className="space-y-1.5">
              <p className="font-display text-base font-semibold text-[#111827] dark:text-[#F3F4F6]">
                {identifierTitle}
              </p>
              {card.summary && (
                <p className="text-sm leading-relaxed text-[#5B6472] dark:text-[#9CA3AF]">
                  {card.summary}
                </p>
              )}
            </div>
          )}

          {card.actionType === 'note' && (
            <p className="text-[15px] leading-relaxed text-[#111827] dark:text-[#F3F4F6]">
              {card.messageBody || card.reminderText || card.title}
            </p>
          )}

          {isAppBlockedByPermission && (
            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-[#92400E] dark:text-[#FDE68A] bg-[#FFFBEB] dark:bg-[#422006]/40 rounded-xl px-3 py-2">
              <span>
                L’autorisation « Applications installées / Accessibilité » est refusée.
              </span>
              {onOpenPermissions && (
                <button
                  type="button"
                  onClick={onOpenPermissions}
                  className="font-semibold text-[var(--accent-text)] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Autoriser
                </button>
              )}
            </div>
          )}

          {isPhoneSmsBlockedByPermission && (
            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-[#92400E] dark:text-[#FDE68A] bg-[#FFFBEB] dark:bg-[#422006]/40 rounded-xl px-3 py-2">
              <span>L’autorisation « Téléphone et SMS » est refusée.</span>
              {onOpenPermissions && (
                <button
                  type="button"
                  onClick={onOpenPermissions}
                  className="font-semibold text-[var(--accent-text)] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Autoriser
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 mt-4">
            {card.actionType === 'identifier' ? (
              <>
                <a
                  href={identifierWebUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onValidate(card)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium inline-flex items-center gap-2 transition-all active:scale-[0.98] whitespace-nowrap shrink-0"
                >
                  <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Chercher sur le web</span>
                </a>

                {permissions.appsAccessibility !== 'denied' ? (
                  <a
                    href={identifierAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => onValidate(card)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                  >
                    <ExternalLink
                      className="w-4 h-4 text-[#5B6472] dark:text-[#9CA3AF] shrink-0"
                      aria-hidden="true"
                    />
                    <span>Ouvrir {identifierAppLabel}</span>
                  </a>
                ) : (
                  onOpenPermissions && (
                    <button
                      type="button"
                      onClick={onOpenPermissions}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FFFBEB] dark:bg-[#422006]/40 text-[#92400E] dark:text-[#FDE68A] text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Autoriser l’ouverture d’applis
                    </button>
                  )
                )}

                <button
                  type="button"
                  onClick={() => handleOpenEdit(false)}
                  className="min-h-[44px] px-3.5 py-2 bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-sm font-medium rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Pencil
                    className="w-3.5 h-3.5 text-[#5B6472] dark:text-[#9CA3AF]"
                    aria-hidden="true"
                  />
                  <span>Modifier</span>
                </button>
              </>
            ) : (
              <>
                {href && !isBlockedByPermission ? (
                  <a
                    href={href}
                    target={isExternalWeb ? '_blank' : undefined}
                    rel={isExternalWeb ? 'noopener noreferrer' : undefined}
                    onClick={() => onValidate(card)}
                    className={`min-h-[44px] px-5 py-2 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] whitespace-nowrap shrink-0 ${
                      card.actionType === 'whatsapp'
                        ? isValidated
                          ? 'bg-[#ECFDF5] dark:bg-[#14532D]/40 text-[#15803D] dark:text-[#4ADE80]'
                          : 'bg-[#15803D] text-white hover:bg-[#166534]'
                        : isValidated
                          ? 'bg-[#ECFDF5] dark:bg-[#14532D]/40 text-[#15803D] dark:text-[#4ADE80]'
                          : 'bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]'
                    }`}
                  >
                    {card.actionType === 'whatsapp' && (
                      <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {card.actionType === 'whatsapp'
                        ? 'Envoyer sur WhatsApp'
                        : isValidated
                          ? card.actionType === 'ouvrir_appli'
                            ? 'Rouvrir'
                            : 'Renvoyer'
                          : 'Valider'}
                    </span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (isBlockedByPermission && onOpenPermissions) {
                        onOpenPermissions();
                      } else if (
                        (card.actionType === 'appel' || card.actionType === 'whatsapp') &&
                        !card.phone
                      ) {
                        handleOpenEdit(true);
                      } else {
                        onValidate(card);
                      }
                    }}
                    className={`min-h-[44px] px-5 py-2 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer ${
                      isValidated
                        ? 'bg-[#ECFDF5] dark:bg-[#14532D]/40 text-[#15803D] dark:text-[#4ADE80]'
                        : 'bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]'
                    }`}
                  >
                    <span>
                      {isBlockedByPermission
                        ? 'Gérer autorisation'
                        : isValidated
                          ? 'Enregistré'
                          : (card.actionType === 'appel' || card.actionType === 'whatsapp') &&
                              !card.phone
                            ? 'Ajouter numéro'
                            : 'Valider'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleOpenEdit(false)}
                  className="min-h-[44px] px-4 py-2 bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-sm font-medium rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Pencil
                    className="w-3.5 h-3.5 text-[#5B6472] dark:text-[#9CA3AF]"
                    aria-hidden="true"
                  />
                  <span>Modifier</span>
                </button>
              </>
            )}

            {(card.actionType === 'message' || card.actionType === 'whatsapp') && (
              <button
                type="button"
                onClick={() => void handleCopyMessage()}
                disabled={!(card.messageBody || '').trim()}
                aria-label="Copier le texte"
                className="min-h-[44px] px-3.5 py-2 bg-[#F3F4F6]/80 dark:bg-[#1B202C]/80 hover:bg-[#E5E7EB] dark:hover:bg-[#232938] disabled:opacity-45 text-[#111827] dark:text-[#F3F4F6] text-xs font-medium rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed ml-auto"
              >
                {copied ? (
                  <>
                    <Check
                      className="w-3.5 h-3.5 text-[#15803D] dark:text-[#4ADE80]"
                      aria-hidden="true"
                    />
                    <span className="text-[#15803D] dark:text-[#4ADE80]">Copié</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copier le texte</span>
                  </>
                )}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
