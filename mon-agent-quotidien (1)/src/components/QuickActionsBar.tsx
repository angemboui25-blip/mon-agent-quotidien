import {
  Bell,
  ExternalLink,
  MessageSquare,
  Phone,
  ScanSearch,
} from 'lucide-react';
import type { ActionType, QuickActionConfig } from '../types.ts';
import { QUICK_ACTIONS } from '../utils/actions.ts';

interface QuickActionsBarProps {
  onSelectQuickAction: (action: QuickActionConfig) => void;
  activePrefillType?: ActionType | null;
}

export function QuickActionsBar({
  onSelectQuickAction,
  activePrefillType,
}: QuickActionsBarProps) {
  const getIcon = (id: ActionType) => {
    const cls = 'w-4 h-4 shrink-0';
    switch (id) {
      case 'message':
        return <MessageSquare className={cls} aria-hidden="true" />;
      case 'appel':
        return <Phone className={cls} aria-hidden="true" />;
      case 'rappel':
        return <Bell className={cls} aria-hidden="true" />;
      case 'ouvrir_appli':
        return <ExternalLink className={cls} aria-hidden="true" />;
      case 'identifier':
        return <ScanSearch className={cls} aria-hidden="true" />;
      default:
        return null;
    }
  };

  return (
    <div
      aria-label="Barre d’actions rapides"
      className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1"
    >
      {QUICK_ACTIONS.map((action) => {
        const isActive = activePrefillType === action.id;
        return (
          <button
            key={action.id}
            type="button"
            onClick={() => onSelectQuickAction(action)}
            className={`min-h-[44px] px-4 py-2 rounded-2xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer border ${
              isActive
                ? 'bg-[var(--accent)] border-[var(--accent)] text-white shadow-xs'
                : 'bg-white dark:bg-[#131720] border-[#E4E7EC] dark:border-[#232938] text-[#111827] dark:text-[#F3F4F6] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]'
            }`}
          >
            {getIcon(action.id)}
            <span>{action.label}</span>
          </button>
        );
      })}
    </div>
  );
}
