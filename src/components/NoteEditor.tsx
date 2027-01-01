import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { prepareImageAttachment } from '../lib/imageAttachment';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  CheckSquare,
  ChevronDown,
  Copy,
  Download,
  ImagePlus,
  Mic,
  MoreVertical,
  Palette,
  Pin,
  Plus,
  RotateCcw,
  Share2,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  AnimatedCheckmark,
  M3_EMPHASIZED_DECEL,
  SPRING_BOUNCY,
  SPRING_GENTLE,
  SPRING_SNAPPY,
  spawnRipple,
} from '../motion';
import {
  CATEGORY_ICONS,
  COLOR_THEMES,
  type Note,
  type NoteCategory,
  type NoteColor,
} from '../types';
import { ScallopedBadge } from './ScallopedBadge';

interface NoteEditorProps {
  note: Note;
  showBackButton?: boolean;
  onBack: () => void;
  onUpdateNote: (updated: Note) => void;
  onDeleteNote: (noteId: string) => void;
  onRestoreNote: (noteId: string) => void;
  onDuplicateNote: (note: Note) => void;
  onOpenVoiceModal: () => void;
  onShowToast: (msg: string) => void;
}

const CATEGORIES: NoteCategory[] = [
  'Product',
  'Design',
  'Personal',
  'Dev',
  'Reading',
  'Travel',
];

const PALETTE_COLORS: NoteColor[] = [
  'peach',
  'purple',
  'mint',
  'blue',
  'rose',
  'cyan',
  'surface',
];

const ACCENT_WASH: Record<NoteColor, string> = {
  peach: 'from-card-peach/30 dark:from-card-peach/10',
  purple: 'from-card-purple/30 dark:from-card-purple/10',
  mint: 'from-card-mint/30 dark:from-card-mint/10',
  blue: 'from-card-blue/30 dark:from-card-blue/10',
  rose: 'from-card-rose/30 dark:from-card-rose/10',
  cyan: 'from-card-cyan/30 dark:from-card-cyan/10',
  surface: 'from-transparent',
};

export const NoteEditor: React.FC<NoteEditorProps> = ({
  note,
  showBackButton = true,
  onBack,
  onUpdateNote,
  onDeleteNote,
  onRestoreNote,
  onDuplicateNote,
  onOpenVoiceModal,
  onShowToast,
}) => {
  const [showColorMenu, setShowColorMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showCategoryMenu, setShowCategoryMenu] = useState(false);
  const [showChecklist, setShowChecklist] = useState(note.checklist.length > 0);
  const [newCheckItemText, setNewCheckItemText] = useState('');
  const [showAddTagInput, setShowAddTagInput] = useState(false);
  const [newTagText, setNewTagText] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const checkInputRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  // Reset transient dropdowns and checklist visibility when switching notes.
  useEffect(() => {
    setShowColorMenu(false);
    setShowMoreMenu(false);
    setShowCategoryMenu(false);
    setShowAddTagInput(false);
    setNewCheckItemText('');
    setNewTagText('');
    setShowChecklist(note.checklist.length > 0);
    if (!note.title && !note.body && note.checklist.length === 0) {
      titleRef.current?.focus();
    }
  }, [note.id]);

  // Auto-resize body textarea cleanly so writing feels effortless.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, 180)}px`;
  }, [note.id, note.body]);

  // Close menus on outside click.
  useEffect(() => {
    if (!showColorMenu && !showMoreMenu && !showCategoryMenu) return;
    const close = () => {
      setShowColorMenu(false);
      setShowMoreMenu(false);
      setShowCategoryMenu(false);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [showColorMenu, showMoreMenu, showCategoryMenu]);

  const theme = COLOR_THEMES[note.color] || COLOR_THEMES.peach;
  const washClass = ACCENT_WASH[note.color] || ACCENT_WASH.surface;
  const completedCount = note.checklist.filter((c) => c.checked).length;
  const totalCount = note.checklist.length;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const touchUpdated = (partial: Partial<Note>): Note => ({
    ...note,
    ...partial,
    updatedAt: 'Just now',
    updatedTimestamp: Date.now(),
  });

  const handleTogglePin = () => {
    const nextPinned = !note.pinned;
    onUpdateNote(touchUpdated({ pinned: nextPinned }));
    onShowToast(nextPinned ? 'Pinned note' : 'Unpinned note');
  };

  const handleToggleChecklistPanel = () => {
    if (!showChecklist) {
      setShowChecklist(true);
      window.setTimeout(() => checkInputRef.current?.focus(), 60);
    } else if (note.checklist.length === 0) {
      setShowChecklist(false);
    } else {
      checkInputRef.current?.focus();
    }
  };

  const handleAddCheckItem = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCheckItemText.trim();
    if (!trimmed) return;
    onUpdateNote(
      touchUpdated({
        checklistTitle: note.checklistTitle || 'Checklist',
        checklist: [
          ...note.checklist,
          { id: `chk-${Date.now()}`, text: trimmed, checked: false },
        ],
      }),
    );
    setNewCheckItemText('');
  };

  const handleToggleCheckItem = (itemId: string) => {
    onUpdateNote(
      touchUpdated({
        checklist: note.checklist.map((item) =>
          item.id === itemId ? { ...item, checked: !item.checked } : item,
        ),
      }),
    );
  };

  const handleUpdateCheckItemText = (itemId: string, text: string) => {
    onUpdateNote(
      touchUpdated({
        checklist: note.checklist.map((item) =>
          item.id === itemId ? { ...item, text } : item,
        ),
      }),
    );
  };

  const handleDeleteCheckItem = (itemId: string) => {
    const next = note.checklist.filter((item) => item.id !== itemId);
    onUpdateNote(touchUpdated({ checklist: next }));
    if (next.length === 0) setShowChecklist(false);
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTagText.trim().replace(/^#/, '').toLowerCase();
    if (clean && !note.tags.includes(clean)) {
      onUpdateNote(touchUpdated({ tags: [...note.tags, clean] }));
    }
    setNewTagText('');
    setShowAddTagInput(false);
  };

  const handleCopyText = async () => {
    const checklistLines = note.checklist
      .map((i) => `${i.checked ? '[x]' : '[ ]'} ${i.text}`)
      .join('\n');
    const formatted = [note.title, checklistLines, note.body].filter(Boolean).join('\n\n');
    try {
      await navigator.clipboard.writeText(formatted);
      onShowToast('Copied to clipboard');
    } catch {
      onShowToast('Could not copy to clipboard');
    }
  };

  const handleExportMarkdown = () => {
    const checklistLines = note.checklist
      .map((i) => `- [${i.checked ? 'x' : ' '}] ${i.text}`)
      .join('\n');
    const md = [
      `# ${note.title || 'Untitled note'}`,
      checklistLines,
      note.body,
      note.tags.length > 0 ? note.tags.map((t) => `#${t}`).join(' ') : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const blob = new Blob([`${md}\n`], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(note.title || 'note').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast('Exported Markdown');
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Clear the input straight away so picking the same file twice still fires.
    e.target.value = '';
    if (!file) return;
    try {
      // Downscale first: an untouched phone photo becomes megabytes of base64
      // and the whole note fails to sync.
      const prepared = await prepareImageAttachment(file);
      onUpdateNote(
        touchUpdated({
          attachments: [
            ...note.attachments,
            { id: `att-${Date.now()}`, name: prepared.name, dataUrl: prepared.dataUrl },
          ],
        }),
      );
      onShowToast(
        prepared.resized
          ? `Attached ${prepared.name} (resized to ${Math.round(prepared.bytes / 1024)} KB)`
          : `Attached ${prepared.name}`,
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Could not attach that file.');
    }
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface overflow-hidden">
      {/* Subtle dynamic pastel accent wash along the top */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b ${washClass} to-transparent transition-colors duration-300`}
      />

      {/* Minimal Contextual Top Bar */}
      <header className="relative z-20 shrink-0 flex items-center justify-between gap-2 px-4 sm:px-6 pt-3 pb-2 border-b border-light-outline-variant/35 dark:border-dark-outline-variant/30">
        <div className="flex items-center gap-2 min-w-0">
          {showBackButton && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              transition={SPRING_BOUNCY}
              onClick={onBack}
              aria-label="Back to notes"
              className="scallop-btn relative inline-flex items-center justify-center w-10 h-10 shrink-0 text-light-on-surface dark:text-dark-on-surface cursor-pointer"
            >
              <ScallopedBadge className="scallop-bg absolute inset-0 w-full h-full text-light-surface-container-high dark:text-dark-surface-container-high" />
              <ArrowLeft className="relative z-10 w-4 h-4" strokeWidth={2.1} />
            </motion.button>
          )}
          <span className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate tabular-nums">
            Edited {note.updatedAt}
          </span>
        </div>

        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {!note.trashed && (
            <>
              <motion.button
                type="button"
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.82, rotate: note.pinned ? 18 : -24 }}
                transition={SPRING_BOUNCY}
                onClick={handleTogglePin}
                aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
                title={note.pinned ? 'Unpin' : 'Pin'}
                className={`inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors duration-200 cursor-pointer ${
                  note.pinned
                    ? 'bg-card-peach text-on-card-peach shadow-xs'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                }`}
              >
                <Pin className={`w-4 h-4 ${note.pinned ? 'fill-current' : ''}`} strokeWidth={2} />
              </motion.button>

              <motion.button
                type="button"
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.88 }}
                transition={SPRING_SNAPPY}
                onClick={handleToggleChecklistPanel}
                aria-label="Checklist"
                title="Add checklist"
                className={`inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors duration-200 cursor-pointer ${
                  showChecklist
                    ? 'bg-card-mint text-on-card-mint shadow-xs'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                }`}
              >
                <CheckSquare className="w-4 h-4" strokeWidth={2} />
              </motion.button>

              {/* Color picker */}
              <div className="relative">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.06 }}
                  whileTap={{ scale: 0.88 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => {
                    setShowColorMenu((v) => !v);
                    setShowMoreMenu(false);
                    setShowCategoryMenu(false);
                  }}
                  aria-label="Note color"
                  title="Note color"
                  className={`inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors cursor-pointer ${
                    showColorMenu
                      ? 'bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                  }`}
                >
                  <Palette className="w-4 h-4" strokeWidth={2} />
                </motion.button>

                <AnimatePresence>
                  {showColorMenu && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.86, y: -6 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.9, y: -4, transition: { duration: 0.12 } }}
                      transition={SPRING_SNAPPY}
                      style={{ transformOrigin: 'top right' }}
                      className="absolute right-0 mt-2 p-2 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-xl flex items-center gap-1.5 z-30"
                    >
                      {PALETTE_COLORS.map((c, idx) => {
                        const cTheme = COLOR_THEMES[c];
                        return (
                          <motion.button
                            key={c}
                            type="button"
                            initial={{ scale: 0.5, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ delay: idx * 0.02, ...SPRING_BOUNCY }}
                            whileHover={{ scale: 1.18 }}
                            whileTap={{ scale: 0.88 }}
                            onClick={() => {
                              onUpdateNote(touchUpdated({ color: c }));
                              setShowColorMenu(false);
                            }}
                            title={cTheme.label}
                            aria-label={cTheme.label}
                            className={`w-6 h-6 rounded-full flex items-center justify-center cursor-pointer ${
                              c === 'surface'
                                ? 'bg-light-surface-container dark:bg-dark-surface-container border border-light-outline/50 dark:border-dark-outline/50'
                                : cTheme.bgClass
                            } ${
                              note.color === c
                                ? 'ring-2 ring-light-primary dark:ring-dark-primary ring-offset-1 ring-offset-light-surface-container-lowest dark:ring-offset-dark-surface-container-high'
                                : ''
                            }`}
                          >
                            {note.color === c && (
                              <Check
                                className={`w-3.5 h-3.5 ${
                                  c === 'surface'
                                    ? 'text-light-on-surface dark:text-dark-on-surface'
                                    : cTheme.textClass
                                }`}
                                strokeWidth={2.5}
                              />
                            )}
                          </motion.button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </>
          )}

          {/* Overflow menu */}
          <div className="relative">
            <motion.button
              type="button"
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.88 }}
              transition={SPRING_SNAPPY}
              onClick={() => {
                setShowMoreMenu((v) => !v);
                setShowColorMenu(false);
                setShowCategoryMenu(false);
              }}
              aria-label="More options"
              title="More options"
              className={`inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors cursor-pointer ${
                showMoreMenu
                  ? 'bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
              }`}
            >
              <MoreVertical className="w-4 h-4" strokeWidth={2} />
            </motion.button>

            <AnimatePresence>
              {showMoreMenu && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.9, y: -6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.92, y: -4, transition: { duration: 0.12 } }}
                  transition={SPRING_SNAPPY}
                  style={{ transformOrigin: 'top right' }}
                  className="absolute right-0 mt-2 w-48 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-xl py-1.5 z-30 text-[13px] overflow-hidden"
                >
                  <button
                    type="button"
                    onPointerDown={spawnRipple}
                    onClick={() => {
                      setShowMoreMenu(false);
                      void handleCopyText();
                    }}
                    className="m3-ripple w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition-colors cursor-pointer"
                  >
                    <Share2 className="w-4 h-4 opacity-75" />
                    <span>Copy text</span>
                  </button>
                  <button
                    type="button"
                    onPointerDown={spawnRipple}
                    onClick={() => {
                      setShowMoreMenu(false);
                      onDuplicateNote(note);
                    }}
                    className="m3-ripple w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition-colors cursor-pointer"
                  >
                    <Copy className="w-4 h-4 opacity-75" />
                    <span>Duplicate</span>
                  </button>
                  <button
                    type="button"
                    onPointerDown={spawnRipple}
                    onClick={() => {
                      setShowMoreMenu(false);
                      handleExportMarkdown();
                    }}
                    className="m3-ripple w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4 opacity-75" />
                    <span>Export Markdown</span>
                  </button>
                  {!note.trashed && (
                    <>
                      <div className="my-1 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40" />
                      <button
                        type="button"
                        onPointerDown={spawnRipple}
                        onClick={() => {
                          setShowMoreMenu(false);
                          setShowAddTagInput(true);
                        }}
                        className="m3-ripple w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition-colors cursor-pointer"
                      >
                        <Tag className="w-4 h-4 opacity-75" />
                        <span>Add tag</span>
                      </button>
                      <button
                        type="button"
                        onPointerDown={spawnRipple}
                        onClick={() => {
                          setShowMoreMenu(false);
                          fileInputRef.current?.click();
                        }}
                        className="m3-ripple w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition-colors cursor-pointer"
                      >
                        <ImagePlus className="w-4 h-4 opacity-75" />
                        <span>Attach image</span>
                      </button>
                      <button
                        type="button"
                        onPointerDown={spawnRipple}
                        onClick={() => {
                          setShowMoreMenu(false);
                          onOpenVoiceModal();
                        }}
                        className="m3-ripple w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition-colors cursor-pointer"
                      >
                        <Mic className="w-4 h-4 opacity-75" />
                        <span>Voice note</span>
                      </button>
                      <button
                        type="button"
                        onPointerDown={spawnRipple}
                        onClick={() => {
                          onUpdateNote(touchUpdated({ archived: !note.archived, pinned: false }));
                          setShowMoreMenu(false);
                          onShowToast(note.archived ? 'Restored from Archive' : 'Archived note');
                        }}
                        className="m3-ripple w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition-colors cursor-pointer"
                      >
                        {note.archived ? (
                          <ArchiveRestore className="w-4 h-4 opacity-75" />
                        ) : (
                          <Archive className="w-4 h-4 opacity-75" />
                        )}
                        <span>{note.archived ? 'Unarchive' : 'Archive'}</span>
                      </button>
                    </>
                  )}
                  <div className="my-1 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40" />
                  <button
                    type="button"
                    onPointerDown={spawnRipple}
                    onClick={() => {
                      setShowMoreMenu(false);
                      onDeleteNote(note.id);
                    }}
                    className="m3-ripple w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-light-error dark:text-dark-error hover:bg-light-error-container/30 dark:hover:bg-dark-error-container/30 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{note.trashed ? 'Delete forever' : 'Move to Trash'}</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      {/* Trash Notice Banner */}
      <AnimatePresence initial={false}>
        {note.trashed && (
          <motion.div
            initial={{ opacity: 0, y: -10, height: 0 }}
            animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: -8, height: 0 }}
            transition={{ duration: 0.22, ease: M3_EMPHASIZED_DECEL }}
            className="relative z-10 shrink-0 overflow-hidden px-4 sm:px-6"
          >
            <div className="mt-3 mx-auto max-w-3xl rounded-2xl bg-card-rose/40 dark:bg-card-rose/15 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-on-card-rose dark:text-card-rose">
                This note is in Trash.
              </span>
              <div className="flex items-center gap-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => onRestoreNote(note.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container font-semibold text-light-on-surface dark:text-dark-on-surface cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restore</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => onDeleteNote(note.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-light-error text-white font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete forever</span>
                </motion.button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Clean Writing Surface */}
      <div className="relative z-10 flex-1 overflow-y-auto overscroll-contain px-5 sm:px-8 py-6">
        <div className="mx-auto w-full max-w-3xl flex flex-col gap-5">
          {/* Category pill */}
          <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
            <div className="relative">
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                transition={SPRING_SNAPPY}
                onClick={() => {
                  setShowCategoryMenu((v) => !v);
                  setShowColorMenu(false);
                  setShowMoreMenu(false);
                }}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition-colors duration-250 hover:opacity-90 ${
                  note.color === 'surface'
                    ? 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    : `${theme.bgClass} ${theme.textClass}`
                }`}
              >
                <span>{note.category}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 opacity-80 transition-transform duration-200 ${
                    showCategoryMenu ? 'rotate-180' : ''
                  }`}
                />
              </motion.button>

              <AnimatePresence>
                {showCategoryMenu && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.92, y: -4, transition: { duration: 0.12 } }}
                    transition={SPRING_SNAPPY}
                    style={{ transformOrigin: 'top left' }}
                    className="absolute left-0 mt-1.5 w-36 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-xl py-1 z-30 overflow-hidden"
                  >
                    {CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onPointerDown={spawnRipple}
                        onClick={() => {
                          onUpdateNote(
                            touchUpdated({ category: cat, icon: CATEGORY_ICONS[cat] || note.icon }),
                          );
                          setShowCategoryMenu(false);
                        }}
                        className="m3-ripple w-full px-3 py-1.5 text-left text-xs font-medium flex items-center justify-between hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition-colors cursor-pointer"
                      >
                        <span>{cat}</span>
                        {note.category === cat && (
                          <Check className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
                        )}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Title */}
          <input
            ref={titleRef}
            type="text"
            value={note.title}
            onChange={(e) => onUpdateNote(touchUpdated({ title: e.target.value }))}
            placeholder="Title"
            aria-label="Note title"
            className="w-full bg-transparent border-0 p-0 text-[26px] sm:text-[30px] leading-[1.2] tracking-[-0.02em] font-semibold text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline/70 dark:placeholder:text-dark-outline/70 focus:outline-none select-text"
          />

          {/* Note Prose */}
          <textarea
            ref={bodyRef}
            value={note.body}
            onChange={(e) => onUpdateNote(touchUpdated({ body: e.target.value }))}
            placeholder="Write a note..."
            aria-label="Note body"
            className="w-full min-h-[180px] bg-transparent border-0 p-0 font-body text-[15px] leading-[1.7] text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline/70 dark:placeholder:text-dark-outline/70 focus:outline-none resize-none select-text"
          />

          {/* Checklist (smooth spring reveal when present or toggled on) */}
          <AnimatePresence initial={false}>
            {showChecklist && (
              <motion.section
                key="checklist-panel"
                initial={{ opacity: 0, y: 10, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98, transition: { duration: 0.16 } }}
                transition={SPRING_GENTLE}
                aria-label="Checklist"
                className="rounded-[20px] bg-light-surface-container dark:bg-dark-surface-container p-4 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={note.checklistTitle || 'Checklist'}
                    onChange={(e) =>
                      onUpdateNote(touchUpdated({ checklistTitle: e.target.value }))
                    }
                    aria-label="Checklist title"
                    className="bg-transparent border-0 p-0 text-xs font-bold uppercase tracking-[0.08em] text-on-card-mint dark:text-card-mint focus:outline-none"
                  />
                  {totalCount > 0 && (
                    <motion.span
                      key={`${completedCount}-${totalCount}`}
                      initial={{ scale: 0.85 }}
                      animate={{ scale: 1 }}
                      transition={SPRING_BOUNCY}
                      className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums"
                    >
                      {completedCount}/{totalCount}
                    </motion.span>
                  )}
                </div>

                {totalCount > 0 && (
                  <div className="h-1 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest overflow-hidden">
                    <motion.div
                      initial={false}
                      animate={{ width: `${progressPct}%` }}
                      transition={SPRING_GENTLE}
                      className="h-full rounded-full bg-card-mint"
                    />
                  </div>
                )}

                {note.checklist.length > 0 && (
                  <ul className="flex flex-col gap-2">
                    <AnimatePresence initial={false}>
                      {note.checklist.map((item) => (
                        <motion.li
                          key={item.id}
                          layout="position"
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, x: -12, transition: { duration: 0.15 } }}
                          transition={SPRING_SNAPPY}
                          className="group flex items-center gap-2.5"
                        >
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.8 }}
                            animate={{ scale: item.checked ? [1, 1.18, 1] : 1 }}
                            transition={SPRING_BOUNCY}
                            onClick={() => handleToggleCheckItem(item.id)}
                            aria-label={
                              item.checked ? `Uncheck ${item.text}` : `Check ${item.text}`
                            }
                            className={`w-5 h-5 rounded-[6px] flex items-center justify-center shrink-0 transition-colors duration-200 cursor-pointer ${
                              item.checked
                                ? 'bg-card-mint text-on-card-mint'
                                : 'border-[1.8px] border-light-outline dark:border-dark-outline hover:border-card-mint'
                            }`}
                          >
                            <AnimatedCheckmark checked={item.checked} className="w-3.5 h-3.5" />
                          </motion.button>
                          <input
                            type="text"
                            value={item.text}
                            onChange={(e) => handleUpdateCheckItemText(item.id, e.target.value)}
                            className={`flex-1 min-w-0 bg-transparent border-0 p-0 font-body text-[14px] focus:outline-none select-text transition-opacity duration-200 ${
                              item.checked
                                ? 'line-through opacity-60 text-light-on-surface-variant dark:text-dark-on-surface-variant'
                                : 'text-light-on-surface dark:text-dark-on-surface'
                            }`}
                          />
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.82 }}
                            onClick={() => handleDeleteCheckItem(item.id)}
                            aria-label="Remove item"
                            className="opacity-40 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 w-6 h-6 rounded-full flex items-center justify-center text-light-outline dark:text-dark-outline hover:text-light-error dark:hover:text-dark-error transition-opacity cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </motion.button>
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                )}

                <form
                  onSubmit={handleAddCheckItem}
                  className="flex items-center gap-2.5 pt-1 border-t border-light-outline-variant/30 dark:border-dark-outline-variant/30"
                >
                  <Plus className="w-4 h-4 text-light-outline dark:text-dark-outline shrink-0" />
                  <input
                    ref={checkInputRef}
                    type="text"
                    value={newCheckItemText}
                    onChange={(e) => setNewCheckItemText(e.target.value)}
                    placeholder="Add item..."
                    className="flex-1 min-w-0 bg-transparent border-0 p-0 font-body text-[14px] text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline dark:placeholder:text-dark-outline focus:outline-none select-text"
                  />
                  <AnimatePresence>
                    {newCheckItemText.trim() && (
                      <motion.button
                        type="submit"
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.8 }}
                        whileTap={{ scale: 0.92 }}
                        transition={SPRING_SNAPPY}
                        className="px-2.5 py-1 rounded-full bg-card-mint text-on-card-mint text-xs font-semibold cursor-pointer"
                      >
                        Add
                      </motion.button>
                    )}
                  </AnimatePresence>
                </form>
              </motion.section>
            )}
          </AnimatePresence>

          {/* Existing code/spec callouts */}
          {note.callouts.length > 0 && (
            <div className="flex flex-col gap-2">
              {note.callouts.map((callout) => (
                <div
                  key={callout.id}
                  className="group rounded-[16px] bg-light-surface-container-low dark:bg-dark-surface-container p-3 flex flex-col gap-1 border border-light-outline-variant/35 dark:border-dark-outline-variant/35"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-on-card-cyan dark:text-card-cyan">
                      {callout.label}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateNote(
                          touchUpdated({
                            callouts: note.callouts.filter((c) => c.id !== callout.id),
                          }),
                        )
                      }
                      aria-label="Remove block"
                      className="opacity-40 sm:opacity-0 sm:group-hover:opacity-100 text-light-outline dark:text-dark-outline hover:text-light-error cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <code className="font-mono text-xs break-all select-text">{callout.code}</code>
                </div>
              ))}
            </div>
          )}

          {/* Existing voice memos */}
          {note.voiceMemos.length > 0 && (
            <div className="flex flex-col gap-2">
              {note.voiceMemos.map((memo) => (
                <motion.div
                  key={memo.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={SPRING_GENTLE}
                  className="rounded-[16px] bg-light-surface-container dark:bg-dark-surface-container p-3 flex items-start gap-2.5"
                >
                  <span className="w-7 h-7 rounded-full bg-card-purple text-on-card-purple flex items-center justify-center shrink-0">
                    <Mic className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Voice note · {memo.durationSec}s · {memo.timestamp}
                    </p>
                    <p className="text-xs mt-0.5 select-text">{memo.transcript}</p>
                  </div>
                </motion.div>
              ))}
            </div>
          )}

          {/* Existing image attachments */}
          {note.attachments.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {note.attachments.map((att) => (
                <motion.div
                  key={att.id}
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={SPRING_GENTLE}
                  className="group relative rounded-2xl overflow-hidden bg-light-surface-container dark:bg-dark-surface-container"
                >
                  <img
                    src={att.dataUrl}
                    alt={att.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-32 object-cover transition-transform duration-300 group-hover:scale-103"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateNote(
                        touchUpdated({
                          attachments: note.attachments.filter((a) => a.id !== att.id),
                        }),
                      )
                    }
                    aria-label={`Remove ${att.name}`}
                    className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              ))}
            </div>
          )}

          {/* Tags (animated tonal chips) */}
          {(note.tags.length > 0 || showAddTagInput) && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2">
              <AnimatePresence initial={false}>
                {note.tags.map((tag) => (
                  <motion.span
                    key={tag}
                    layout
                    initial={{ opacity: 0, scale: 0.78 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.78, transition: { duration: 0.12 } }}
                    transition={SPRING_BOUNCY}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant text-xs font-medium"
                  >
                    <span>#{tag}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateNote(touchUpdated({ tags: note.tags.filter((t) => t !== tag) }))
                      }
                      aria-label={`Remove tag ${tag}`}
                      className="hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </motion.span>
                ))}
              </AnimatePresence>

              {showAddTagInput && (
                <form onSubmit={handleAddTag} className="inline-flex">
                  <input
                    type="text"
                    value={newTagText}
                    onChange={(e) => setNewTagText(e.target.value)}
                    onBlur={() => {
                      if (!newTagText.trim()) setShowAddTagInput(false);
                    }}
                    placeholder="tag-name"
                    autoFocus
                    className="w-28 px-2.5 py-1 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high text-xs focus:outline-none focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary"
                  />
                </form>
              )}
            </div>
          )}
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleImageUpload}
        className="hidden"
      />
    </div>
  );
};
