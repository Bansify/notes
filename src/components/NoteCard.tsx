import React from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  Code2,
  Mic,
  Palette,
  Pin,
  Plane,
  Rocket,
  StickyNote,
  User,
} from 'lucide-react';
import {
  AnimatedCheckmark,
  M3_EMPHASIZED_DECEL,
  SPRING_BOUNCY,
  SPRING_GENTLE,
  spawnRipple,
  staggerDelay,
} from '../motion';
import { COLOR_THEMES, type Note, type NoteCategory } from '../types';
import { ScallopedBadge } from './ScallopedBadge';

const CATEGORY_ICON: Record<
  NoteCategory,
  React.ComponentType<{ className?: string; strokeWidth?: number }>
> = {
  Product: Rocket,
  Design: Palette,
  Personal: User,
  Dev: Code2,
  Reading: BookOpen,
  Travel: Plane,
};

interface NoteCardProps {
  ref?: React.Ref<HTMLDivElement>;
  note: Note;
  index?: number;
  isSelected?: boolean;
  variant?: 'pastel-pinned' | 'tonal-bento' | 'list';
  radiusClass?: string;
  onSelect: (noteId: string) => void;
  onTogglePin: (e: React.MouseEvent, noteId: string) => void;
  onToggleCheckItem?: (e: React.MouseEvent, noteId: string, itemId: string) => void;
}

export const NoteCard: React.FC<NoteCardProps> = ({
  ref,
  note,
  index = 0,
  isSelected = false,
  variant = 'tonal-bento',
  radiusClass,
  onSelect,
  onTogglePin,
  onToggleCheckItem,
}) => {
  const theme = COLOR_THEMES[note.color] || COLOR_THEMES.peach;
  const Icon = CATEGORY_ICON[note.category] || StickyNote;
  const completedCount = note.checklist.filter((item) => item.checked).length;
  const totalChecklist = note.checklist.length;
  const preview =
    note.body.trim() ||
    note.checklist.map((i) => i.text).join(' · ') ||
    'Empty note';

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(note.id);
    }
  };

  const entryTransition = {
    layout: SPRING_GENTLE,
    opacity: { duration: 0.22, delay: staggerDelay(index), ease: M3_EMPHASIZED_DECEL },
    y: { duration: 0.28, delay: staggerDelay(index), ease: M3_EMPHASIZED_DECEL },
    scale: { duration: 0.26, delay: staggerDelay(index), ease: M3_EMPHASIZED_DECEL },
  };

  if (variant === 'list') {
    return (
      <motion.div
        ref={ref}
        layout="position"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.14 } }}
        whileTap={{ scale: 0.992 }}
        transition={entryTransition}
        role="button"
        tabIndex={0}
        onPointerDown={spawnRipple}
        onClick={() => onSelect(note.id)}
        onKeyDown={handleKeyDown}
        className={`group m3-ripple flex items-center gap-3.5 px-4 py-3.5 cursor-pointer text-left transition-colors ${
          radiusClass || 'rounded-[18px]'
        } ${
          isSelected
            ? 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest ring-1 ring-light-primary/50 dark:ring-dark-primary/50'
            : 'bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
        }`}
      >
        <span
          className={`relative z-10 w-9 h-9 rounded-[12px] ${theme.iconBgClass} flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105`}
        >
          <Icon className="w-4 h-4" strokeWidth={2} />
        </span>

        <div className="relative z-10 min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-[14.5px] font-semibold text-light-on-surface dark:text-dark-on-surface truncate">
              {note.title || 'Untitled note'}
            </h3>
            <span className="hidden sm:inline-block text-[11px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
              {note.category}
            </span>
          </div>
          <p className="text-[13px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate mt-0.5">
            {preview}
          </p>
        </div>

        <div className="relative z-10 flex items-center gap-2 shrink-0">
          {totalChecklist > 0 && (
            <span className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              {completedCount}/{totalChecklist}
            </span>
          )}
          <span className="text-[11px] font-mono text-light-outline dark:text-dark-outline tabular-nums">
            {note.updatedAt}
          </span>
          {!note.trashed && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.8, rotate: note.pinned ? 18 : -24 }}
              transition={SPRING_BOUNCY}
              onClick={(e) => onTogglePin(e, note.id)}
              aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-opacity cursor-pointer hover:bg-black/10 dark:hover:bg-white/10 ${
                note.pinned
                  ? 'opacity-100 text-amber-600 dark:text-card-peach'
                  : 'opacity-40 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 text-light-on-surface-variant dark:text-dark-on-surface-variant'
              }`}
            >
              <Pin className={`w-3.5 h-3.5 ${note.pinned ? 'fill-current' : ''}`} strokeWidth={2} />
            </motion.button>
          )}
        </div>
      </motion.div>
    );
  }

  if (variant === 'pastel-pinned' && note.color !== 'surface') {
    return (
      <motion.div
        ref={ref}
        layout="position"
        initial={{ opacity: 0, y: 12, scale: 0.965 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, scale: 0.93, transition: { duration: 0.16 } }}
        whileHover={{ y: -2.5 }}
        whileTap={{ scale: 0.98 }}
        transition={entryTransition}
        role="button"
        tabIndex={0}
        onPointerDown={spawnRipple}
        onClick={() => onSelect(note.id)}
        onKeyDown={handleKeyDown}
        className={`group m3-ripple note-card-shadow h-full relative overflow-hidden rounded-[22px] ${theme.bgClass} ${theme.textClass} p-4 flex flex-col justify-between gap-3 cursor-pointer text-left ${
          isSelected
            ? 'ring-2 ring-light-primary dark:ring-dark-primary ring-offset-2 ring-offset-light-surface dark:ring-offset-dark-surface'
            : ''
        }`}
      >
        <ScallopedBadge
          className={`absolute -right-5 -bottom-5 w-24 h-24 ${theme.textClass} opacity-[0.09] transition-transform duration-500 ease-[cubic-bezier(0.34,1.4,0.64,1)] group-hover:rotate-18 group-hover:scale-110`}
        />

        <div className="relative z-10 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`px-2.5 py-0.5 rounded-full ${theme.badgeBgClass} text-[11px] font-semibold whitespace-nowrap shrink-0`}
            >
              {note.category}
            </span>
            <motion.button
              type="button"
              whileHover={{ scale: 1.12 }}
              whileTap={{ scale: 0.78, rotate: 22 }}
              transition={SPRING_BOUNCY}
              onClick={(e) => onTogglePin(e, note.id)}
              aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
              className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/10 transition-colors cursor-pointer"
            >
              <Pin className={`w-3.5 h-3.5 ${note.pinned ? 'fill-current' : ''}`} strokeWidth={2} />
            </motion.button>
          </div>

          <h3 className="text-[15.5px] leading-[21px] font-semibold text-balance">
            {note.title || 'Untitled note'}
          </h3>

          {note.checklist.length > 0 ? (
            <ul className="flex flex-col gap-1.5 pt-0.5">
              {note.checklist.slice(0, 3).map((item) => (
                <li
                  key={item.id}
                  onClick={(e) => onToggleCheckItem?.(e, note.id, item.id)}
                  className="flex items-center gap-2 hover:opacity-85 transition-opacity"
                >
                  <motion.span
                    animate={{ scale: item.checked ? [1, 1.22, 1] : 1 }}
                    transition={SPRING_BOUNCY}
                    className={`w-4 h-4 rounded-[5px] flex items-center justify-center shrink-0 transition-colors duration-150 ${
                      item.checked
                        ? 'bg-current/20 border border-current/40'
                        : 'border-[1.6px] border-current/55'
                    }`}
                  >
                    <AnimatedCheckmark checked={item.checked} className="w-3 h-3" />
                  </motion.span>
                  <span
                    className={`text-[13px] leading-[18px] truncate transition-opacity duration-200 ${
                      item.checked ? 'line-through opacity-65' : ''
                    }`}
                  >
                    {item.text}
                  </span>
                </li>
              ))}
              {note.checklist.length > 3 && (
                <li className="font-mono text-[11px] opacity-75 pl-6 tabular-nums">
                  +{note.checklist.length - 3} more
                </li>
              )}
            </ul>
          ) : (
            <p className="text-[13px] leading-[18px] line-clamp-3 opacity-85">{preview}</p>
          )}
        </div>

        <div className="relative z-10 flex items-center justify-between gap-2 pt-1">
          <span className="font-mono text-[11.5px] opacity-80 tabular-nums">{note.updatedAt}</span>
          {totalChecklist > 0 && (
            <motion.span
              key={`${completedCount}-${totalChecklist}`}
              initial={{ scale: 0.85 }}
              animate={{ scale: 1 }}
              transition={SPRING_BOUNCY}
              className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-black/10 tabular-nums"
            >
              {completedCount}/{totalChecklist}
            </motion.span>
          )}
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      ref={ref}
      layout="position"
      initial={{ opacity: 0, y: 12, scale: 0.965 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.93, transition: { duration: 0.16 } }}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.98 }}
      transition={entryTransition}
      role="button"
      tabIndex={0}
      onPointerDown={spawnRipple}
      onClick={() => onSelect(note.id)}
      onKeyDown={handleKeyDown}
      className={`group m3-ripple note-card-shadow h-full relative rounded-[22px] p-4 flex flex-col justify-between gap-3 cursor-pointer text-left ${
        isSelected
          ? 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest ring-2 ring-light-primary/70 dark:ring-dark-primary/70'
          : 'bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
      }`}
    >
      <div className="relative z-10 flex flex-col gap-2 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-7 h-7 rounded-[10px] ${theme.iconBgClass} flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-108 group-hover:-rotate-3`}
            >
              <Icon className="w-3.5 h-3.5" strokeWidth={2.1} />
            </span>
            <span className={`text-[11.5px] font-semibold truncate ${theme.accentTextClass}`}>
              {note.category}
            </span>
          </div>

          {!note.trashed && (
            <motion.button
              type="button"
              whileHover={{ scale: 1.12 }}
              whileTap={{ scale: 0.78, rotate: -24 }}
              transition={SPRING_BOUNCY}
              onClick={(e) => onTogglePin(e, note.id)}
              aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-opacity cursor-pointer hover:bg-black/10 dark:hover:bg-white/10 ${
                note.pinned
                  ? 'opacity-100 text-amber-600 dark:text-card-peach'
                  : 'opacity-45 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 text-light-on-surface-variant dark:text-dark-on-surface-variant'
              }`}
            >
              <Pin className={`w-3.5 h-3.5 ${note.pinned ? 'fill-current' : ''}`} strokeWidth={2} />
            </motion.button>
          )}
        </div>

        <h3 className="text-[15.5px] leading-[21px] font-semibold text-light-on-surface dark:text-dark-on-surface text-balance">
          {note.title || 'Untitled note'}
        </h3>

        <p className="text-[13px] leading-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-3">
          {preview}
        </p>
      </div>

      <div className="relative z-10 flex items-center justify-between gap-2 pt-1">
        <span className="font-mono text-[11.5px] text-light-outline dark:text-dark-outline tabular-nums">
          {note.updatedAt}
        </span>

        <div className="flex items-center gap-2">
          {note.voiceMemos.length > 0 && (
            <Mic className="w-3.5 h-3.5 text-light-primary dark:text-card-purple" strokeWidth={2} />
          )}
          {totalChecklist > 0 && (
            <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              {completedCount}/{totalChecklist}
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );
};
