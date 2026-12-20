import { Bell, Check, Trash2, X } from 'lucide-react';
import type { ReminderItem, SavedContact } from '../types.ts';

interface RemindersListContentProps {
  reminders: ReminderItem[];
  contacts: SavedContact[];
  onToggleReminder: (id: string) => void;
  onDeleteReminder: (id: string) => void;
  onQuickCallOrMessage?: (prompt: string) => void;
  onOpenAllContacts?: () => void;
}

function RemindersListContent({
  reminders,
  contacts,
  onToggleReminder,
  onDeleteReminder,
  onQuickCallOrMessage,
  onOpenAllContacts,
}: RemindersListContentProps) {
  const activeCount = reminders.filter((r) => !r.done).length;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
            Rappels enregistrés
          </h2>
          <span className="text-xs text-[#5B6472] dark:text-[#9CA3AF] tabular-nums">
            {activeCount} actif{activeCount > 1 ? 's' : ''}
          </span>
        </div>

        {reminders.length === 0 ? (
          <div className="rounded-xl bg-[#F7F8FA] dark:bg-[#1B202C] px-4 py-5 text-center">
            <Bell className="w-5 h-5 text-[#5B6472] dark:text-[#9CA3AF] mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm text-[#5B6472] dark:text-[#9CA3AF]">
              Aucun rappel pour le moment. Demandez à Adrien : « Rappelle-moi d’acheter du pain à 18h ».
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#F1F3F5] dark:divide-[#202634]">
            {reminders.map((item) => (
              <li key={item.id} className="flex items-center gap-3 py-2.5">
                <button
                  type="button"
                  onClick={() => onToggleReminder(item.id)}
                  aria-label={
                    item.done ? 'Marquer comme à faire' : 'Marquer comme terminé'
                  }
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <span
                    className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                      item.done
                        ? 'bg-[#15803D] border-[#15803D] text-white'
                        : 'border-[#CBD5E1] dark:border-[#374151] bg-white dark:bg-[#1B202C] hover:border-[var(--accent)]'
                    }`}
                  >
                    {item.done && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                  </span>
                </button>

                <div className="min-w-0 flex-1">
                  <p
                    className={`text-sm font-medium leading-snug ${
                      item.done
                        ? 'line-through text-[#9CA3AF] dark:text-[#6B7280]'
                        : 'text-[#111827] dark:text-[#F3F4F6]'
                    }`}
                  >
                    {item.text}
                  </p>
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] tabular-nums mt-0.5">
                    {item.timeLabel}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onDeleteReminder(item.id)}
                  aria-label="Supprimer le rappel"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#9CA3AF] hover:text-[#DC2626] shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {contacts.length > 0 && (
        <div className="pt-4 border-t border-[#E4E7EC] dark:border-[#232938]">
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="font-display text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
              Contacts rapides
            </h3>
            {onOpenAllContacts && (
              <button
                type="button"
                onClick={onOpenAllContacts}
                className="text-xs font-medium text-[var(--accent-text)] hover:underline cursor-pointer"
              >
                Gérer
              </button>
            )}
          </div>
          <ul className="divide-y divide-[#F1F3F5] dark:divide-[#202634]">
            {contacts.slice(0, 5).map((contact) => (
              <li
                key={contact.id}
                className="flex items-center justify-between gap-2 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#111827] dark:text-[#F3F4F6] truncate">
                    {contact.name}
                    {contact.relation ? ` · ${contact.relation}` : ''}
                  </p>
                  <p className="text-xs text-[#5B6472] dark:text-[#9CA3AF] tabular-nums">
                    {contact.phone}
                  </p>
                </div>
                {onQuickCallOrMessage && (
                  <button
                    type="button"
                    onClick={() =>
                      onQuickCallOrMessage(
                        `Adrien, écris à ${contact.name} sur WhatsApp : `
                      )
                    }
                    className="min-h-[44px] px-3 text-xs font-medium text-[#15803D] dark:text-[#4ADE80] hover:bg-[#ECFDF5] dark:hover:bg-[#14532D]/40 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    WhatsApp
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

interface RemindersPanelProps {
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  reminders: ReminderItem[];
  contacts: SavedContact[];
  onToggleReminder: (id: string) => void;
  onDeleteReminder: (id: string) => void;
  onQuickCallOrMessage: (prompt: string) => void;
  onOpenAllContacts: () => void;
}

export function RemindersPanel({
  isOpenMobile,
  onCloseMobile,
  reminders,
  contacts,
  onToggleReminder,
  onDeleteReminder,
  onQuickCallOrMessage,
  onOpenAllContacts,
}: RemindersPanelProps) {
  return (
    <>
      <aside className="glass-card hidden lg:block bg-white dark:bg-[#131720] border border-[#E4E7EC] dark:border-[#232938] rounded-2xl p-5 self-start sticky top-20">
        <RemindersListContent
          reminders={reminders}
          contacts={contacts}
          onToggleReminder={onToggleReminder}
          onDeleteReminder={onDeleteReminder}
          onQuickCallOrMessage={onQuickCallOrMessage}
          onOpenAllContacts={onOpenAllContacts}
        />
      </aside>

      {isOpenMobile && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end bg-black/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Mes rappels"
          onClick={onCloseMobile}
        >
          <div
            className="bg-white dark:bg-[#131720] border-t border-[#E4E7EC] dark:border-[#232938] rounded-t-3xl max-h-[80vh] flex flex-col shadow-xl animate-card-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pt-3 pb-2 px-5 border-b border-[#F1F3F5] dark:border-[#202634]">
              <div className="w-10 h-1.5 bg-[#D1D5DB] dark:bg-[#374151] rounded-full mx-auto mb-3" />
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-[#111827] dark:text-[#F3F4F6]">
                  Mes rappels & contacts
                </h2>
                <button
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="Fermer"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5B6472] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white -mr-2 cursor-pointer"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="p-5 overflow-y-auto">
              <RemindersListContent
                reminders={reminders}
                contacts={contacts}
                onToggleReminder={onToggleReminder}
                onDeleteReminder={onDeleteReminder}
                onQuickCallOrMessage={(prompt) => {
                  onQuickCallOrMessage(prompt);
                  onCloseMobile();
                }}
                onOpenAllContacts={() => {
                  onOpenAllContacts();
                  onCloseMobile();
                }}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
