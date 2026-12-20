import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileUp,
  Info,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  Settings,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { useRef, useState } from 'react';
import {
  openAndroidAppSettings,
  parseVCardContacts,
  pickNativeContacts,
} from '../platform/androidBridge.ts';
import type { PermissionsState, SavedContact } from '../types.ts';

interface ContactsViewProps {
  contacts: SavedContact[];
  permissions: PermissionsState;
  onAddContact: (contact: Omit<SavedContact, 'id'>) => void;
  onImportContacts: (items: Array<Omit<SavedContact, 'id'>>) => number;
  onUpdateContact: (contact: SavedContact) => void;
  onDeleteContact: (id: string) => void;
  onStartPromptWithContact: (prompt: string) => void;
  onOpenPermissions: () => void;
  onSyncContactsPermission?: (decision: 'granted' | 'denied') => void;
}

type ContactFeedback = {
  tone: 'success' | 'denied' | 'info' | 'error';
  title: string;
  detail?: string;
  showVCardFallback?: boolean;
};

export function ContactsView({
  contacts,
  permissions,
  onAddContact,
  onImportContacts,
  onUpdateContact,
  onDeleteContact,
  onStartPromptWithContact,
  onOpenPermissions,
  onSyncContactsPermission,
}: ContactsViewProps) {
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [phone, setPhone] = useState('');
  const [feedback, setFeedback] = useState<ContactFeedback | null>(null);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [isPickingNative, setIsPickingNative] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editRelation, setEditRelation] = useState('');
  const [editPhone, setEditPhone] = useState('');

  const vcardInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    if (!cleanName || !cleanPhone) {
      setFeedback({
        tone: 'error',
        title: 'Indiquez au moins un nom et un numéro WhatsApp / tél.',
      });
      return;
    }
    onAddContact({
      name: cleanName,
      relation: relation.trim() || undefined,
      phone: cleanPhone,
    });
    setName('');
    setRelation('');
    setPhone('');
    setSettingsNotice(null);
    setFeedback({
      tone: 'success',
      title: `Contact « ${cleanName} » ajouté.`,
      detail:
        'Enregistré dans votre carnet local et prêt pour WhatsApp, SMS et appels.',
    });
  };

  const handleNativeContactPick = async () => {
    setFeedback(null);
    setSettingsNotice(null);
    setIsPickingNative(true);
    try {
      const result = await pickNativeContacts();

      if (result.status === 'permission_denied') {
        onSyncContactsPermission?.('denied');
        setFeedback({
          tone: 'denied',
          title: 'Autorisation Contacts (READ_CONTACTS) refusée',
          detail:
            'Adrien ne peut pas accéder au répertoire du téléphone tant que la permission est refusée. Accordez-la dans les réglages Android, ou utilisez l’import .vcf / la saisie directe ci-dessus.',
          showVCardFallback: true,
        });
        return;
      }

      if (result.status === 'picked') {
        onSyncContactsPermission?.('granted');
        const addedCount = onImportContacts(result.contacts);
        const previewNames = result.contacts
          .map((c) => c.name)
          .slice(0, 2)
          .join(', ');
        if (addedCount > 0) {
          setFeedback({
            tone: 'success',
            title: `${addedCount} contact${addedCount > 1 ? 's' : ''} ajouté${addedCount > 1 ? 's' : ''} depuis le téléphone.`,
            detail: previewNames
              ? `Enregistré(s) dans votre carnet local : ${previewNames}${result.contacts.length > 2 ? '…' : ''}.`
              : undefined,
          });
        } else {
          setFeedback({
            tone: 'info',
            title: 'Ce contact est déjà enregistré dans votre carnet local.',
          });
        }
        return;
      }

      if (result.status === 'cancelled') {
        setFeedback({
          tone: 'info',
          title: 'Sélection de contact annulée.',
        });
        return;
      }

      if (result.status === 'error') {
        setFeedback({
          tone: 'error',
          title:
            result.errorMessage ||
            'Erreur du sélecteur de contacts natif. Utilisez l’import .vcf ou la saisie manuelle.',
          showVCardFallback: true,
        });
        nameInputRef.current?.focus();
        return;
      }

      // Clean fallback when native Capacitor Contacts / Android Contact Picker is unavailable
      setFeedback({
        tone: 'info',
        title: 'Sélection native indisponible sur cette cible.',
        detail:
          'Vous pouvez importer un fichier .vcf ou saisir directement le nom, le lien et le numéro WhatsApp / tél. dans les champs ci-dessus.',
        showVCardFallback: true,
      });
      nameInputRef.current?.focus();
    } catch {
      setFeedback({
        tone: 'error',
        title: 'Impossible d’ouvrir le sélecteur de contacts natif.',
        detail:
          'Utilisez « Importer .vcf » ou la saisie directe ci-dessus pour ajouter votre contact.',
        showVCardFallback: true,
      });
      nameInputRef.current?.focus();
    } finally {
      setIsPickingNative(false);
    }
  };

  const handleOpenContactsSettings = () => {
    const res = openAndroidAppSettings('contacts');
    setSettingsNotice(res.message);
  };

  const handleVCardUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    setSettingsNotice(null);
    try {
      const content = await file.text();
      const parsed = parseVCardContacts(content);
      if (parsed.length === 0) {
        setFeedback({
          tone: 'error',
          title: 'Aucun contact exploitable trouvé dans ce fichier .vcf.',
        });
      } else {
        const addedCount = onImportContacts(parsed);
        if (addedCount > 0) {
          setFeedback({
            tone: 'success',
            title: `${addedCount} contact${addedCount > 1 ? 's' : ''} ajouté${addedCount > 1 ? 's' : ''} depuis le fichier .vcf.`,
          });
        } else {
          setFeedback({
            tone: 'info',
            title: 'Tous les contacts du fichier .vcf existent déjà dans votre carnet.',
          });
        }
      }
    } catch {
      setFeedback({
        tone: 'error',
        title: 'Impossible de lire ce fichier de contacts (.vcf).',
      });
    } finally {
      e.target.value = '';
    }
  };

  const startEdit = (contact: SavedContact) => {
    setEditingId(contact.id);
    setEditName(contact.name);
    setEditRelation(contact.relation ?? '');
    setEditPhone(contact.phone);
  };

  const handleSaveEdit = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    const cleanName = editName.trim();
    const cleanPhone = editPhone.trim();
    if (!cleanName || !cleanPhone) return;
    onUpdateContact({
      id,
      name: cleanName,
      relation: editRelation.trim() || undefined,
      phone: cleanPhone,
    });
    setEditingId(null);
    setFeedback({
      tone: 'success',
      title: `Contact « ${cleanName} » mis à jour.`,
    });
  };

  const inputClass =
    'w-full min-h-[44px] px-3 rounded-xl border border-[#D1D5DB] dark:border-[#2A3142] bg-[#F9FAFB] dark:bg-[#1B202C] text-sm text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:border-[var(--accent)] focus:bg-white dark:focus:bg-[#131720]';

  return (
    <div className="space-y-4 animate-card-enter">
      {permissions.contacts === 'denied' && feedback?.tone !== 'denied' && (
        <div className="bg-[#FFFBEB] dark:bg-[#422006]/40 border border-[#FDE68A] dark:border-[#92400E] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#92400E] dark:text-[#FDE68A]">
            L’autorisation « Contacts » est refusée : la lecture du répertoire téléphone est bloquée, mais l’ajout manuel et l’import .vcf restent disponibles.
          </p>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenContactsSettings}
              className="min-h-[40px] px-3.5 py-2 bg-white dark:bg-[#131720] border border-[#FCD34D] dark:border-[#B45309] rounded-xl text-xs font-medium text-[#111827] dark:text-[#F3F4F6] hover:bg-[#FEF3C7] dark:hover:bg-[#1B202C] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Réglages Android</span>
            </button>
            <button
              type="button"
              onClick={onOpenPermissions}
              className="min-h-[40px] px-3.5 py-2 bg-white dark:bg-[#131720] border border-[#FCD34D] dark:border-[#B45309] rounded-xl text-xs font-medium text-[#111827] dark:text-[#F3F4F6] hover:bg-[#FEF3C7] dark:hover:bg-[#1B202C] whitespace-nowrap cursor-pointer"
            >
              Autorisations
            </button>
          </div>
        </div>
      )}

      {/* Add & Import contact card */}
      <div className="glass-card bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] rounded-2xl p-5">
        <h1 className="font-display text-lg font-semibold text-[#111827] dark:text-[#F3F4F6]">
          Mes contacts
        </h1>
        <p className="text-sm text-[#5B6472] dark:text-[#9CA3AF] mt-1">
          Ajoutez ou importez vos contacts en local pour qu’Adrien prépare directement leurs appels, SMS et WhatsApp.
        </p>

        <form onSubmit={handleAddSubmit} className="mt-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                Nom *
              </label>
              <input
                ref={nameInputRef}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex. : Maman, Paul"
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                Lien (optionnel)
              </label>
              <input
                type="text"
                value={relation}
                onChange={(e) => setRelation(e.target.value)}
                placeholder="Ex. : Famille, Travail"
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5B6472] dark:text-[#9CA3AF] mb-1">
                Numéro WhatsApp / tél. *
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Ex. : 06 12 34 56 78"
                className={`${inputClass} tabular-nums`}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              className="min-h-[44px] px-5 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium rounded-xl inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Ajouter le contact</span>
            </button>

            <button
              type="button"
              disabled={isPickingNative}
              onClick={() => void handleNativeContactPick()}
              className="min-h-[44px] px-4 py-2 bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] disabled:opacity-60 text-[#111827] dark:text-[#F3F4F6] text-sm font-medium rounded-xl inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download
                className="w-4 h-4 text-[#5B6472] dark:text-[#9CA3AF]"
                aria-hidden="true"
              />
              <span>
                {isPickingNative
                  ? 'Ouverture du répertoire…'
                  : 'Sélectionner depuis le téléphone'}
              </span>
            </button>

            <input
              ref={vcardInputRef}
              type="file"
              accept=".vcf,text/vcard"
              onChange={(e) => void handleVCardUpload(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => vcardInputRef.current?.click()}
              className="min-h-[44px] px-4 py-2 bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-sm font-medium rounded-xl inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileUp
                className="w-4 h-4 text-[#5B6472] dark:text-[#9CA3AF]"
                aria-hidden="true"
              />
              <span>Importer .vcf</span>
            </button>
          </div>

          {feedback && (
            <div
              role="status"
              className={`rounded-xl border p-3.5 text-sm flex items-start gap-2.5 ${
                feedback.tone === 'success'
                  ? 'bg-[#ECFDF5] dark:bg-[#14532D]/35 border-[#A7F3D0] dark:border-[#166534] text-[#065F46] dark:text-[#A7F3D0]'
                  : feedback.tone === 'denied'
                    ? 'bg-[#FEF2F2] dark:bg-[#450A0A]/35 border-[#FECACA] dark:border-[#991B1B] text-[#991B1B] dark:text-[#FCA5A5]'
                    : feedback.tone === 'error'
                      ? 'bg-[#FEF2F2] dark:bg-[#450A0A]/35 border-[#FECACA] dark:border-[#991B1B] text-[#DC2626] dark:text-[#F87171]'
                      : 'bg-[#F8FAFC] dark:bg-[#1B202C] border-[#CBD5E1] dark:border-[#2A3142] text-[#334155] dark:text-[#CBD5E1]'
              }`}
            >
              {feedback.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              ) : feedback.tone === 'denied' ? (
                <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              ) : feedback.tone === 'error' ? (
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              ) : (
                <Info className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              )}

              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="font-medium leading-snug">{feedback.title}</p>
                {feedback.detail && (
                  <p className="text-xs opacity-90 leading-relaxed">{feedback.detail}</p>
                )}

                {(feedback.tone === 'denied' || feedback.showVCardFallback) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {feedback.tone === 'denied' && (
                      <>
                        <button
                          type="button"
                          onClick={handleOpenContactsSettings}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#131720] border border-[#FECACA] dark:border-[#991B1B] text-xs font-medium text-[#111827] dark:text-[#F3F4F6] hover:bg-[#FEF2F2] dark:hover:bg-[#1B202C] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Ouvrir les réglages Android</span>
                        </button>
                        <button
                          type="button"
                          onClick={onOpenPermissions}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#131720] border border-[#FECACA] dark:border-[#991B1B] text-xs font-medium text-[#111827] dark:text-[#F3F4F6] hover:bg-[#FEF2F2] dark:hover:bg-[#1B202C] cursor-pointer"
                        >
                          Onglet Autorisations
                        </button>
                      </>
                    )}
                    {feedback.showVCardFallback && (
                      <button
                        type="button"
                        onClick={() => vcardInputRef.current?.click()}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#131720] border border-[#D1D5DB] dark:border-[#2A3142] text-xs font-medium text-[#111827] dark:text-[#F3F4F6] hover:bg-[#F3F4F6] dark:hover:bg-[#232938] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Importer un fichier .vcf</span>
                      </button>
                    )}
                  </div>
                )}

                {settingsNotice && feedback.tone === 'denied' && (
                  <p className="text-xs opacity-90 pt-0.5">{settingsNotice}</p>
                )}
              </div>
            </div>
          )}

          {settingsNotice && feedback?.tone !== 'denied' && (
            <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF]">
              {settingsNotice}
            </p>
          )}
        </form>
      </div>

      {/* Contacts list */}
      <div className="glass-card bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] rounded-2xl">
        <div className="px-5 py-3.5 border-b border-[#F1F3F5] dark:border-[#202634] flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
            Carnet local
          </h2>
          <span className="text-xs text-[#5B6472] dark:text-[#9CA3AF] tabular-nums">
            {contacts.length} contact{contacts.length > 1 ? 's' : ''}
          </span>
        </div>

        {contacts.length === 0 ? (
          <div className="p-8 text-center">
            <Users className="w-6 h-6 text-[#9CA3AF] mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm text-[#5B6472] dark:text-[#9CA3AF]">
              Aucun contact enregistré pour le moment. Ajoutez ou importez un proche ci-dessus.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#F1F3F5] dark:divide-[#202634]">
            {contacts.map((contact) => (
              <li key={contact.id} className="p-4 sm:px-5">
                {editingId === contact.id ? (
                  <form
                    onSubmit={(e) => handleSaveEdit(e, contact.id)}
                    className="space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="Nom"
                        aria-label="Nom du contact"
                        className={inputClass}
                      />
                      <input
                        type="text"
                        value={editRelation}
                        onChange={(e) => setEditRelation(e.target.value)}
                        placeholder="Lien (optionnel)"
                        aria-label="Lien du contact"
                        className={inputClass}
                      />
                      <input
                        type="tel"
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        placeholder="Numéro"
                        aria-label="Numéro du contact"
                        className={`${inputClass} tabular-nums`}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        className="min-h-[44px] px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium rounded-xl cursor-pointer"
                      >
                        Enregistrer
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="min-h-[44px] px-4 py-2 bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-sm font-medium rounded-xl cursor-pointer"
                      >
                        Annuler
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F4F6] truncate">
                          {contact.name}
                        </span>
                        {contact.relation && (
                          <>
                            <span className="text-xs text-[#9CA3AF]" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-xs text-[#5B6472] dark:text-[#9CA3AF] truncate">
                              {contact.relation}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-sm text-[#5B6472] dark:text-[#9CA3AF] tabular-nums mt-0.5">
                        {contact.phone}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onStartPromptWithContact(
                            `Adrien, écris à ${contact.name} sur WhatsApp : `
                          )
                        }
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-[#ECFDF5] dark:bg-[#14532D]/40 hover:bg-[#DCFCE7] dark:hover:bg-[#14532D]/60 text-[#15803D] dark:text-[#4ADE80] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>WhatsApp</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onStartPromptWithContact(
                            `Prépare un message pour ${contact.name} `
                          )
                        }
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <MessageSquare
                          className="w-3.5 h-3.5 text-[#5B6472] dark:text-[#9CA3AF]"
                          aria-hidden="true"
                        />
                        <span>SMS</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onStartPromptWithContact(`Appelle ${contact.name}`)
                        }
                        aria-label={`Appeler ${contact.name}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#F3F4F6] dark:bg-[#1B202C] hover:bg-[#E5E7EB] dark:hover:bg-[#232938] text-[#111827] dark:text-[#F3F4F6] cursor-pointer"
                      >
                        <Phone
                          className="w-4 h-4 text-[#5B6472] dark:text-[#9CA3AF]"
                          aria-hidden="true"
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => startEdit(contact)}
                        aria-label={`Modifier ${contact.name}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-[#F3F4F6] dark:hover:bg-[#1B202C] text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteContact(contact.id)}
                        aria-label={`Supprimer ${contact.name}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-[#FEF2F2] dark:hover:bg-[#450A0A]/40 text-[#9CA3AF] hover:text-[#DC2626] dark:hover:text-[#F87171] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
