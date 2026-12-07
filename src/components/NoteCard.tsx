import React from 'react';
import { COLOR_THEMES, Note } from '../types';
import { ScallopedBadge } from './ScallopedBadge';

interface NoteCardProps {
  note: Note;
  isSelected?: boolean;
  onSelect: (noteId: string) => void;
  onTogglePin: (e: React.MouseEvent, noteId: string) => void;
  onToggleCheckItem?: (e: React.MouseEvent, noteId: string, itemId: string) => void;
  variant?: 'pastel-pinned' | 'tonal-bento';
}

export const NoteCard: React.FC<NoteCardProps> = ({
  note,
  isSelected = false,
  onSelect,
  onTogglePin,
  onToggleCheckItem,
  variant = 'tonal-bento',
}) => {
  const theme = COLOR_THEMES[note.color] || COLOR_THEMES.peach;
  const isPastel = variant === 'pastel-pinned';

  const completedCount = note.checklist.filter((item) => item.checked).length;
  const totalChecklist = note.checklist.length;

  if (isPastel) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => onSelect(note.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(note.id);
          }
        }}
        className={`group h-full relative overflow-hidden rounded-[24px] ${theme.bgClass} ${theme.textClass} p-4 flex flex-col justify-between gap-3 cursor-pointer text-left transition-all duration-150 ease-out hover:scale-[1.01] active:scale-[0.99] ${
          isSelected
            ? 'ring-2 ring-light-primary dark:ring-dark-primary ring-offset-2 ring-offset-light-surface dark:ring-offset-dark-surface'
            : ''
        }`}
      >
        {/* Bottom-Right Scalloped Watermark */}
        <ScallopedBadge
          variant="watermark"
          className={`absolute -right-5 -bottom-5 w-24 h-24 ${theme.textClass} opacity-10 transition-transform duration-200 group-hover:rotate-12`}
        />

        <div className="relative z-10 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`px-2.5 py-0.5 rounded-full ${theme.badgeBgClass} font-label text-xs font-semibold tracking-wide whitespace-nowrap shrink-0`}
            >
              {note.category}
            </span>
            <button
              type="button"
              onClick={(e) => onTogglePin(e, note.id)}
              aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
              title={note.pinned ? 'Unpin note' : 'Pin note'}
              className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/10 transition-colors"
            >
              <span
                className={`material-symbols-outlined icon-sm ${
                  note.pinned ? 'material-filled' : ''
                }`}
              >
                push_pin
              </span>
            </button>
          </div>

          <h3 className="font-title text-[16px] leading-[22px] font-medium text-balance">
            {note.title || 'Untitled Note'}
          </h3>

          {note.checklist.length > 0 ? (
            <ul className="flex flex-col gap-1.5">
              {note.checklist.slice(0, 3).map((item) => (
                <li
                  key={item.id}
                  onClick={(e) =>
                    onToggleCheckItem && onToggleCheckItem(e, note.id, item.id)
                  }
                  className="flex items-center gap-1.5 hover:opacity-80 transition-opacity"
                >
                  <span
                    className="material-symbols-outlined icon-sm shrink-0"
                    aria-hidden="true"
                  >
                    {item.checked ? 'check_box' : 'check_box_outline_blank'}
                  </span>
                  <span
                    className={`font-body text-[13px] leading-[18px] truncate ${
                      item.checked ? 'line-through opacity-75' : ''
                    }`}
                  >
                    {item.text}
                  </span>
                </li>
              ))}
              {note.checklist.length > 3 && (
                <li className="font-mono text-[11px] opacity-75 pl-5 tabular-nums">
                  +{note.checklist.length - 3} more items
                </li>
              )}
            </ul>
          ) : (
            <p className="font-body text-[13px] leading-[18px] line-clamp-3 opacity-90">
              {note.body}
            </p>
          )}
        </div>

        <div className="relative z-10 flex items-center justify-between gap-2 pt-1">
          <span className="font-mono text-[12px] leading-[16px] font-medium opacity-85 tabular-nums">
            {note.updatedAt}
          </span>
          {totalChecklist > 0 && (
            <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-black/10 tabular-nums">
              {completedCount}/{totalChecklist}
            </span>
          )}
        </div>
      </div>
    );
  }

  // Tonal Bento Card (Recent Notes)
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(note.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(note.id);
        }
      }}
      className={`group h-full relative rounded-[24px] bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high p-4 flex flex-col justify-between gap-3 cursor-pointer text-left transition-all duration-150 ease-out ${
        isSelected
          ? 'ring-2 ring-card-purple dark:ring-card-purple bg-light-surface-container-high dark:bg-dark-surface-container-high'
          : ''
      }`}
    >
      <div className="flex flex-col gap-2.5 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span
            className={`w-8 h-8 rounded-[12px] ${theme.iconBgClass} flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105`}
          >
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">
              {note.icon || 'description'}
            </span>
          </span>

          <div className="flex items-center gap-1">
            <span
              className={`font-label text-[12px] leading-[16px] font-semibold ${theme.accentTextClass} whitespace-nowrap`}
            >
              {note.category}
            </span>
            <button
              type="button"
              onClick={(e) => onTogglePin(e, note.id)}
              aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
              title={note.pinned ? 'Unpin note' : 'Pin note'}
              className="opacity-0 group-hover:opacity-100 focus:opacity-100 w-7 h-7 rounded-full flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest transition-all"
            >
              <span
                className={`material-symbols-outlined icon-sm ${
                  note.pinned ? 'material-filled' : ''
                }`}
              >
                push_pin
              </span>
            </button>
          </div>
        </div>

        <h3 className="font-title text-[16px] leading-[22px] font-medium text-light-on-surface dark:text-dark-on-surface text-balance">
          {note.title || 'Untitled Note'}
        </h3>

        {note.category === 'Dev' && note.callouts.length > 0 ? (
          <p className="font-mono text-[12px] leading-[16px] text-light-on-surface-variant dark:text-dark-on-surface-variant break-words line-clamp-2">
            {note.body || note.callouts[0].code}
          </p>
        ) : (
          <p className="font-body text-[13px] leading-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2">
            {note.body ||
              note.checklist.map((i) => i.text).join(', ') ||
              'Empty note...'}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="font-mono text-[12px] leading-[16px] text-light-outline dark:text-dark-outline tabular-nums">
          {note.updatedAt}
        </span>

        <div className="flex items-center gap-1.5">
          {note.voiceMemos.length > 0 && (
            <span
              title={`${note.voiceMemos.length} voice note`}
              className="material-symbols-outlined icon-sm text-card-purple"
            >
              graphic_eq
            </span>
          )}
          {totalChecklist > 0 && (
            <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              {completedCount}/{totalChecklist}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
