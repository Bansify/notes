import React, { useRef, useState } from 'react';
import {
  CATEGORY_ICONS,
  COLOR_THEMES,
  Note,
  NoteCategory,
  NoteColor,
} from '../types';
import { ScallopedBadge } from './ScallopedBadge';

interface NoteEditorProps {
  note: Note;
  onBack: () => void;
  onUpdateNote: (updated: Note) => void;
  onDeleteNote: (noteId: string) => void;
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
];

export const NoteEditor: React.FC<NoteEditorProps> = ({
  note,
  onBack,
  onUpdateNote,
  onDeleteNote,
  onDuplicateNote,
  onOpenVoiceModal,
  onShowToast,
}) => {
  const [showColorMenu, setShowColorMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showCategoryMenu, setShowCategoryMenu] = useState(false);
  const [newCheckItemText, setNewCheckItemText] = useState('');
  const [newTagText, setNewTagText] = useState('');
  const [showAddTagInput, setShowAddTagInput] = useState(false);
  const [showAddCallout, setShowAddCallout] = useState(false);
  const [calloutLabel, setCalloutLabel] = useState('Sync endpoint');
  const [calloutCode, setCalloutCode] = useState('');

  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const theme = COLOR_THEMES[note.color] || COLOR_THEMES.peach;
  const completedCount = note.checklist.filter((c) => c.checked).length;
  const totalCount = note.checklist.length;

  const touchUpdated = (partial: Partial<Note>): Note => ({
    ...note,
    ...partial,
    updatedAt: 'Just now',
    updatedTimestamp: Date.now(),
  });

  const handleTogglePin = () => {
    const nextPinned = !note.pinned;
    onUpdateNote(touchUpdated({ pinned: nextPinned }));
    onShowToast(nextPinned ? 'Pinned to top' : 'Unpinned note');
  };

  const handleColorChange = (color: NoteColor) => {
    onUpdateNote(touchUpdated({ color }));
    setShowColorMenu(false);
  };

  const handleCategoryChange = (category: NoteCategory) => {
    onUpdateNote(
      touchUpdated({
        category,
        icon: CATEGORY_ICONS[category] || note.icon,
      })
    );
    setShowCategoryMenu(false);
  };

  const handleToggleCheckItem = (itemId: string) => {
    const updatedChecklist = note.checklist.map((item) =>
      item.id === itemId ? { ...item, checked: !item.checked } : item
    );
    onUpdateNote(touchUpdated({ checklist: updatedChecklist }));
  };

  const handleUpdateCheckItemText = (itemId: string, text: string) => {
    const updatedChecklist = note.checklist.map((item) =>
      item.id === itemId ? { ...item, text } : item
    );
    onUpdateNote(touchUpdated({ checklist: updatedChecklist }));
  };

  const handleDeleteCheckItem = (itemId: string) => {
    const updatedChecklist = note.checklist.filter((item) => item.id !== itemId);
    onUpdateNote(touchUpdated({ checklist: updatedChecklist }));
  };

  const handleAddCheckItem = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newCheckItemText.trim();
    if (!trimmed) return;
    const newItem = {
      id: `chk-${Date.now()}`,
      text: trimmed,
      checked: false,
    };
    onUpdateNote(
      touchUpdated({
        checklistTitle: note.checklistTitle || 'Checklist items',
        checklist: [...note.checklist, newItem],
      })
    );
    setNewCheckItemText('');
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTagText.trim().replace(/^#/, '').toLowerCase();
    if (!clean) return;
    if (!note.tags.includes(clean)) {
      onUpdateNote(touchUpdated({ tags: [...note.tags, clean] }));
    }
    setNewTagText('');
    setShowAddTagInput(false);
  };

  const handleRemoveTag = (tagToRemove: string) => {
    onUpdateNote(
      touchUpdated({
        tags: note.tags.filter((t) => t !== tagToRemove),
      })
    );
  };

  const handleAddCalloutBlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!calloutCode.trim()) return;
    const newCallout = {
      id: `cal-${Date.now()}`,
      label: calloutLabel.trim() || 'Technical spec',
      code: calloutCode.trim(),
      color: note.color,
    };
    onUpdateNote(
      touchUpdated({
        callouts: [...note.callouts, newCallout],
      })
    );
    setCalloutCode('');
    setShowAddCallout(false);
  };

  const handleRemoveCallout = (id: string) => {
    onUpdateNote(
      touchUpdated({
        callouts: note.callouts.filter((c) => c.id !== id),
      })
    );
  };

  const handleFormatBold = () => {
    const textarea = bodyTextareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = note.body.substring(start, end);
    const replacement = selected ? `**${selected}**` : `**bold text**`;
    const nextBody =
      note.body.substring(0, start) + replacement + note.body.substring(end);
    onUpdateNote(touchUpdated({ body: nextBody }));
    textarea.focus();
  };

  const handleFormatBulletList = () => {
    const nextBody = note.body
      ? `${note.body}\n• New list point`
      : '• First list point';
    onUpdateNote(touchUpdated({ body: nextBody }));
    bodyTextareaRef.current?.focus();
  };

  const handleShareNote = async () => {
    const checklistLines = note.checklist
      .map((i) => `${i.checked ? '[x]' : '[ ]'} ${i.text}`)
      .join('\n');
    const calloutLines = note.callouts
      .map((c) => `${c.label}: ${c.code}`)
      .join('\n');
    const tagsLine = note.tags.map((t) => `#${t}`).join(' ');

    const formatted = [
      `${note.title} (${note.category})`,
      checklistLines ? `\n${note.checklistTitle || 'Checklist'}:\n${checklistLines}` : '',
      note.body ? `\n${note.body}` : '',
      calloutLines ? `\n${calloutLines}` : '',
      tagsLine ? `\n${tagsLine}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(formatted);
      onShowToast('Note copied to clipboard in Markdown format');
    } catch {
      onShowToast('Ready to share note');
    }
  };

  const handleExportMarkdown = () => {
    const checklistLines = note.checklist
      .map((i) => `- [${i.checked ? 'x' : ' '}] ${i.text}`)
      .join('\n');
    const mdContent = `# ${note.title}\n\n**Category:** ${note.category}  \n**Updated:** ${note.updatedAt}\n\n${
      note.checklist.length > 0
        ? `## ${note.checklistTitle || 'Checklist'}\n${checklistLines}\n\n`
        : ''
    }${note.body}\n\n${note.callouts
      .map((c) => `> **${c.label}**: \`${c.code}\``)
      .join('\n\n')}\n\n${note.tags.map((t) => `#${t}`).join(' ')}\n`;

    const blob = new Blob([mdContent], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(note.title || 'bansify-note')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}.md`;
    a.click();
    URL.revokeObjectURL(url);
    setShowMoreMenu(false);
    onShowToast('Downloaded Markdown file');
  };

  /**
   * Attachments are inlined as base64 data URLs and the whole vault is one
   * localStorage key (~5 MB per origin). Base64 inflates bytes by ~33%, so a
   * single 5 MB photo silently blew the budget: the write below failed, the
   * error was swallowed, and the user kept editing a vault that would vanish
   * on reload. Reject oversized files up front, with a real message.
   */
  const MAX_ATTACHMENT_BYTES = 1_000_000; // 1 MB ≈ 1.33 MB once base64-encoded
  const MAX_ATTACHMENT_COUNT = 6;

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (note.attachments.length >= MAX_ATTACHMENT_COUNT) {
      onShowToast(`A note can hold ${MAX_ATTACHMENT_COUNT} images`);
      e.target.value = '';
      return;
    }
    if (!file.type.startsWith('image/')) {
      onShowToast('Only image files can be attached');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      const mb = (file.size / 1024 / 1024).toFixed(1);
      onShowToast(`That image is ${mb} MB — the limit is 1 MB`);
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      onUpdateNote(
        touchUpdated({
          attachments: [
            ...note.attachments,
            {
              id: `att-${Date.now()}`,
              name: file.name,
              dataUrl,
            },
          ],
        })
      );
      onShowToast(`Attached ${file.name}`);
    };
    reader.onerror = () => onShowToast('Could not read that image');
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const tagColorCycle: NoteColor[] = ['purple', 'blue', 'mint', 'peach', 'rose', 'cyan'];

  return (
    <div className="flex flex-col h-full min-h-0 bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface relative overflow-hidden lg:rounded-[28px] border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
      {/* Subtle Top Atmospheric Wash */}
      <div className="relative bg-gradient-to-b from-light-surface-container-high via-light-surface-container-low to-light-surface dark:from-dark-surface-container-high dark:via-dark-surface-container-low dark:to-dark-surface pb-4">
        {/* Top-Right Scalloped Watermark */}
        <ScallopedBadge
          variant="watermark"
          className={`absolute -top-6 -right-10 w-48 h-48 ${theme.accentTextClass} opacity-15`}
        />

        {/* Contextual Editor Top Bar */}
        <header className="relative z-20 px-4 sm:px-6 pt-4 pb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to notes"
            className="relative inline-flex items-center justify-center w-11 h-11 text-light-on-surface dark:text-dark-on-surface hover:opacity-85 transition-opacity cursor-pointer"
          >
            <ScallopedBadge className="absolute inset-0 w-full h-full text-light-surface-container-highest dark:text-dark-surface-container-highest" />
            <span
              className="material-symbols-outlined icon-md relative z-10"
              aria-hidden="true"
            >
              arrow_back
            </span>
          </button>

          <div className="flex items-center gap-1.5 relative">
            {/* Pin Button */}
            <button
              type="button"
              onClick={handleTogglePin}
              aria-label={note.pinned ? 'Pinned' : 'Pin note'}
              title={note.pinned ? 'Unpin note' : 'Pin note'}
              className={`inline-flex items-center justify-center w-10 h-10 rounded-full transition-all duration-150 cursor-pointer ${
                note.pinned
                  ? `${theme.bgClass} ${theme.textClass}`
                  : 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <span
                className={`material-symbols-outlined icon-md ${
                  note.pinned ? 'material-filled' : ''
                }`}
                aria-hidden="true"
              >
                push_pin
              </span>
            </button>

            {/* Note Color Palette Trigger */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowColorMenu(!showColorMenu);
                  setShowMoreMenu(false);
                }}
                aria-label="Note color"
                title="Change pastel theme"
                className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors cursor-pointer"
              >
                <span
                  className="material-symbols-outlined icon-md"
                  aria-hidden="true"
                >
                  palette
                </span>
              </button>

              {showColorMenu && (
                <div className="absolute right-0 mt-2 p-2.5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant/40 dark:border-dark-outline-variant/60 shadow-xl flex items-center gap-2 z-30">
                  {PALETTE_COLORS.map((c) => {
                    const cTheme = COLOR_THEMES[c];
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => handleColorChange(c)}
                        title={cTheme.label}
                        className={`w-7 h-7 rounded-full ${cTheme.bgClass} flex items-center justify-center transition-transform hover:scale-110 ${
                          note.color === c
                            ? 'ring-2 ring-light-on-surface dark:ring-white scale-110'
                            : ''
                        }`}
                      >
                        {note.color === c && (
                          <span
                            className={`material-symbols-outlined icon-sm ${cTheme.textClass}`}
                          >
                            check
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Share Note Button */}
            <button
              type="button"
              onClick={handleShareNote}
              aria-label="Share note"
              title="Copy formatted note"
              className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors cursor-pointer"
            >
              <span
                className="material-symbols-outlined icon-md"
                aria-hidden="true"
              >
                share
              </span>
            </button>

            {/* More Options Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(!showMoreMenu);
                  setShowColorMenu(false);
                }}
                aria-label="More note options"
                className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors cursor-pointer"
              >
                <span
                  className="material-symbols-outlined icon-md"
                  aria-hidden="true"
                >
                  more_vert
                </span>
              </button>

              {showMoreMenu && (
                <div className="absolute right-0 mt-2 w-52 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant/40 dark:border-dark-outline-variant/60 shadow-xl py-1.5 z-30">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddCallout(true);
                      setShowMoreMenu(false);
                    }}
                    className="w-full px-4 py-2.5 text-left text-sm flex items-center gap-2.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition-colors"
                  >
                    <span className="material-symbols-outlined icon-sm text-card-cyan">
                      terminal
                    </span>
                    <span>Add technical spec block</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDuplicateNote(note);
                      setShowMoreMenu(false);
                    }}
                    className="w-full px-4 py-2.5 text-left text-sm flex items-center gap-2.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition-colors"
                  >
                    <span className="material-symbols-outlined icon-sm">
                      content_copy
                    </span>
                    <span>Duplicate note</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportMarkdown}
                    className="w-full px-4 py-2.5 text-left text-sm flex items-center gap-2.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition-colors"
                  >
                    <span className="material-symbols-outlined icon-sm">
                      download
                    </span>
                    <span>Export Markdown (.md)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateNote(touchUpdated({ archived: !note.archived }));
                      setShowMoreMenu(false);
                      onShowToast(
                        note.archived ? 'Restored from Archive' : 'Note archived'
                      );
                    }}
                    className="w-full px-4 py-2.5 text-left text-sm flex items-center gap-2.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition-colors"
                  >
                    <span className="material-symbols-outlined icon-sm">
                      archive
                    </span>
                    <span>{note.archived ? 'Unarchive note' : 'Archive note'}</span>
                  </button>
                  <div className="my-1 border-t border-light-outline-variant/30 dark:border-dark-outline-variant/40" />
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      onDeleteNote(note.id);
                    }}
                    className="w-full px-4 py-2.5 text-left text-sm flex items-center gap-2.5 text-light-error dark:text-dark-error hover:bg-light-error-container/30 dark:hover:bg-dark-error-container/30 transition-colors"
                  >
                    <span className="material-symbols-outlined icon-sm">
                      delete
                    </span>
                    <span>Move to Trash</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Note Metadata & Display Title */}
        <div className="relative z-10 px-4 sm:px-6 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowCategoryMenu(!showCategoryMenu)}
                className={`px-3.5 py-1 rounded-full ${theme.bgClass} ${theme.textClass} font-label text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90 transition-opacity`}
              >
                <span>{note.category}</span>
                <span className="material-symbols-outlined text-[14px]">
                  expand_more
                </span>
              </button>

              {showCategoryMenu && (
                <div className="absolute left-0 mt-1.5 w-40 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant/40 dark:border-dark-outline-variant/60 shadow-xl py-1 z-30">
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => handleCategoryChange(cat)}
                      className={`w-full px-3.5 py-2 text-left text-xs font-semibold flex items-center justify-between hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest ${
                        note.category === cat ? 'text-card-purple' : ''
                      }`}
                    >
                      <span>{cat}</span>
                      {note.category === cat && (
                        <span className="material-symbols-outlined text-[14px]">
                          check
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <span className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              Edited {note.updatedAt}
            </span>
          </div>

          <input
            type="text"
            value={note.title}
            onChange={(e) =>
              onUpdateNote(touchUpdated({ title: e.target.value }))
            }
            placeholder="Note title..."
            className="w-full bg-transparent border-0 p-0 font-headline text-[26px] sm:text-[28px] leading-[34px] tracking-[-0.25px] font-medium text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline dark:placeholder:text-dark-outline focus:outline-none focus:ring-0"
          />
        </div>
      </div>

      {/* Note Editor Body */}
      <main className="flex-1 px-4 sm:px-6 pb-6 pt-2 flex flex-col gap-5 overflow-y-auto">
        {/* Interactive Checklist Card */}
        <section
          className="rounded-[24px] bg-light-surface-container dark:bg-dark-surface-container p-4 sm:p-5 flex flex-col gap-3.5"
          aria-labelledby="checklist-heading"
        >
          <div className="flex items-center justify-between gap-2">
            <input
              id="checklist-heading"
              type="text"
              value={note.checklistTitle || 'Launch milestones'}
              onChange={(e) =>
                onUpdateNote(touchUpdated({ checklistTitle: e.target.value }))
              }
              className="bg-transparent border-0 p-0 font-headline text-sm font-semibold text-on-card-mint dark:text-card-mint focus:outline-none focus:ring-0"
            />
            <span className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums shrink-0">
              {completedCount} / {totalCount} done
            </span>
          </div>

          {/* Progress Bar */}
          {totalCount > 0 && (
            <div className="w-full h-1.5 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest overflow-hidden">
              <div
                className="h-full bg-card-mint transition-all duration-200"
                style={{
                  width: `${Math.round((completedCount / totalCount) * 100)}%`,
                }}
              />
            </div>
          )}

          <ul className="flex flex-col gap-2.5">
            {note.checklist.map((item) => (
              <li
                key={item.id}
                className="group flex items-center gap-3 py-0.5"
              >
                <button
                  type="button"
                  onClick={() => handleToggleCheckItem(item.id)}
                  aria-label={
                    item.checked ? `Mark "${item.text}" incomplete` : `Mark "${item.text}" complete`
                  }
                  className={`w-6 h-6 rounded-[6px] flex items-center justify-center shrink-0 transition-all duration-150 cursor-pointer ${
                    item.checked
                      ? 'bg-card-mint text-on-card-mint'
                      : 'border-2 border-light-outline dark:border-dark-outline hover:border-card-mint'
                  }`}
                >
                  {item.checked && (
                    <span
                      className="material-symbols-outlined icon-sm"
                      aria-hidden="true"
                    >
                      check
                    </span>
                  )}
                </button>

                <input
                  type="text"
                  value={item.text}
                  onChange={(e) =>
                    handleUpdateCheckItemText(item.id, e.target.value)
                  }
                  className={`flex-1 bg-transparent border-0 p-0 font-body text-sm focus:outline-none focus:ring-0 ${
                    item.checked
                      ? 'text-light-on-surface-variant dark:text-dark-on-surface-variant line-through'
                      : 'text-light-on-surface dark:text-dark-on-surface'
                  }`}
                />

                <button
                  type="button"
                  onClick={() => handleDeleteCheckItem(item.id)}
                  aria-label="Remove item"
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 w-6 h-6 rounded-full flex items-center justify-center text-light-outline dark:text-dark-outline hover:text-light-error dark:hover:text-dark-error transition-opacity"
                >
                  <span className="material-symbols-outlined text-[16px]">
                    close
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {/* Add new checklist item */}
          <form
            onSubmit={handleAddCheckItem}
            className="flex items-center gap-3 pt-1 border-t border-light-outline-variant/30 dark:border-dark-outline-variant/30"
          >
            <span className="w-6 h-6 rounded-[6px] border-2 border-dashed border-light-outline/60 dark:border-dark-outline/60 flex items-center justify-center shrink-0 text-light-outline dark:text-dark-outline">
              <span className="material-symbols-outlined text-[15px]">add</span>
            </span>
            <input
              type="text"
              value={newCheckItemText}
              onChange={(e) => setNewCheckItemText(e.target.value)}
              placeholder="Add milestone or task..."
              className="flex-1 bg-transparent border-0 p-0 font-body text-sm text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline dark:placeholder:text-dark-outline focus:outline-none focus:ring-0"
            />
            {newCheckItemText.trim() && (
              <button
                type="submit"
                className="px-2.5 py-1 rounded-full bg-card-mint text-on-card-mint font-label text-xs font-semibold cursor-pointer"
              >
                Add
              </button>
            )}
          </form>
        </section>

        {/* Note Prose & Callout Section */}
        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="note-prose-editor" className="sr-only">
              Note body
            </label>
            <textarea
              id="note-prose-editor"
              ref={bodyTextareaRef}
              rows={4}
              value={note.body}
              onChange={(e) =>
                onUpdateNote(touchUpdated({ body: e.target.value }))
              }
              placeholder="Capture thoughts, specifications, or prose..."
              className="w-full bg-transparent border-0 p-0 font-body text-[14px] leading-[22px] text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline dark:placeholder:text-dark-outline focus:outline-none focus:ring-0 resize-y"
            />
          </div>

          {/* Technical Callout Blocks */}
          {note.callouts.map((callout) => (
            <div
              key={callout.id}
              className="group relative rounded-[20px] bg-light-surface-container-low dark:bg-dark-surface-container-low p-3.5 flex flex-col gap-1 border border-light-outline-variant/25 dark:border-dark-outline-variant/30"
            >
              <div className="flex items-center justify-between">
                <span className="font-label text-xs font-semibold text-on-card-cyan dark:text-card-cyan">
                  {callout.label}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(callout.code);
                      onShowToast('Copied spec to clipboard');
                    }}
                    title="Copy spec"
                    className="opacity-0 group-hover:opacity-100 w-6 h-6 rounded-full flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-opacity"
                  >
                    <span className="material-symbols-outlined text-[15px]">
                      content_copy
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveCallout(callout.id)}
                    title="Remove block"
                    className="opacity-0 group-hover:opacity-100 w-6 h-6 rounded-full flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error transition-opacity"
                  >
                    <span className="material-symbols-outlined text-[15px]">
                      close
                    </span>
                  </button>
                </div>
              </div>
              <code className="font-mono text-xs text-light-on-surface dark:text-dark-on-surface break-all">
                {callout.code}
              </code>
            </div>
          ))}

          {/* Add Technical Callout Form */}
          {showAddCallout && (
            <form
              onSubmit={handleAddCalloutBlock}
              className="rounded-[20px] bg-light-surface-container-low dark:bg-dark-surface-container-low p-3.5 flex flex-col gap-2.5 border border-card-cyan/40"
            >
              <div className="flex items-center justify-between">
                <input
                  type="text"
                  value={calloutLabel}
                  onChange={(e) => setCalloutLabel(e.target.value)}
                  placeholder="Block label (e.g. Sync endpoint)"
                  className="bg-transparent border-0 p-0 font-label text-xs font-semibold text-on-card-cyan dark:text-card-cyan focus:outline-none focus:ring-0"
                />
                <button
                  type="button"
                  onClick={() => setShowAddCallout(false)}
                  className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Cancel
                </button>
              </div>
              <input
                type="text"
                value={calloutCode}
                onChange={(e) => setCalloutCode(e.target.value)}
                placeholder="POST /v1/vault/notes/sync • AES-256-GCM"
                className="w-full bg-light-surface-container dark:bg-dark-surface-container rounded-xl px-3 py-2 font-mono text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none"
                autoFocus
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-3 py-1 rounded-full bg-card-cyan text-on-card-cyan font-label text-xs font-semibold"
                >
                  Save Spec Block
                </button>
              </div>
            </form>
          )}

          {/* Voice Memos List */}
          {note.voiceMemos.length > 0 && (
            <div className="flex flex-col gap-2">
              {note.voiceMemos.map((memo) => (
                <div
                  key={memo.id}
                  className="rounded-[20px] bg-light-surface-container-low dark:bg-dark-surface-container-low p-3.5 flex items-start gap-3 border border-card-purple/30"
                >
                  <span className="w-8 h-8 rounded-full bg-card-purple text-on-card-purple flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined icon-sm">
                      graphic_eq
                    </span>
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-xs font-semibold text-card-purple">
                        Voice Note • {memo.durationSec}s
                      </span>
                      <span className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums">
                        {memo.timestamp}
                      </span>
                    </div>
                    <p className="font-body text-xs text-light-on-surface dark:text-dark-on-surface mt-1">
                      “{memo.transcript}”
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Image Attachments */}
          {note.attachments.length > 0 && (
            <div className="grid grid-cols-2 gap-2.5">
              {note.attachments.map((att) => (
                <div
                  key={att.id}
                  className="group relative rounded-2xl overflow-hidden bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant/30 dark:border-dark-outline-variant/30"
                >
                  <img
                    src={att.dataUrl}
                    alt={att.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-32 object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateNote(
                        touchUpdated({
                          attachments: note.attachments.filter(
                            (a) => a.id !== att.id
                          ),
                        })
                      )
                    }
                    aria-label="Remove attachment"
                    className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <span className="material-symbols-outlined text-[16px]">
                      close
                    </span>
                  </button>
                  <div className="px-2.5 py-1.5 text-[11px] font-mono truncate text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {att.name}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Expressive Pastel Tag Chips */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {note.tags.map((tag, idx) => {
              const chipColor = tagColorCycle[idx % tagColorCycle.length];
              const chipTheme = COLOR_THEMES[chipColor];
              return (
                <span
                  key={tag}
                  className={`group inline-flex items-center gap-1 px-3 py-1 rounded-full ${chipTheme.bgClass} ${chipTheme.textClass} font-label text-xs font-semibold`}
                >
                  <span>#{tag}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(tag)}
                    aria-label={`Remove tag ${tag}`}
                    className="w-4 h-4 rounded-full inline-flex items-center justify-center hover:bg-black/15 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[13px]">
                      close
                    </span>
                  </button>
                </span>
              );
            })}

            {showAddTagInput ? (
              <form onSubmit={handleAddTag} className="inline-flex items-center">
                <input
                  type="text"
                  value={newTagText}
                  onChange={(e) => setNewTagText(e.target.value)}
                  onBlur={() => {
                    if (!newTagText.trim()) setShowAddTagInput(false);
                  }}
                  placeholder="#tag-name"
                  autoFocus
                  className="w-28 px-3 py-1 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high font-label text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:ring-1 focus:ring-card-purple"
                />
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setShowAddTagInput(true)}
                className="px-3 py-1 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface font-label text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[14px]">
                  add
                </span>
                <span>Tag</span>
              </button>
            )}
          </div>
        </section>
      </main>

      {/* Hidden File Input for Image Attachment */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleImageUpload}
        className="hidden"
      />

      {/* Expressive Bottom Formatting Pill Dock */}
      <footer className="px-4 sm:px-6 pb-4 pt-2">
        <div className="w-full rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high px-3 py-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleFormatBold}
              aria-label="Bold"
              title="Insert bold text"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest transition-colors cursor-pointer"
            >
              <span
                className="material-symbols-outlined icon-md"
                aria-hidden="true"
              >
                format_bold
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                const inputEl = document.querySelector<HTMLInputElement>(
                  'input[placeholder="Add milestone or task..."]'
                );
                inputEl?.focus();
              }}
              aria-label="Checklist"
              title="Add checklist milestone"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full text-on-card-mint dark:text-card-mint hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest transition-colors cursor-pointer"
            >
              <span
                className="material-symbols-outlined icon-md"
                aria-hidden="true"
              >
                check_box
              </span>
            </button>
            <button
              type="button"
              onClick={handleFormatBulletList}
              aria-label="Bulleted list"
              title="Append bullet item"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest transition-colors cursor-pointer"
            >
              <span
                className="material-symbols-outlined icon-md"
                aria-hidden="true"
              >
                format_list_bulleted
              </span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach image"
              title="Attach image"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest transition-colors cursor-pointer"
            >
              <span
                className="material-symbols-outlined icon-md"
                aria-hidden="true"
              >
                image
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenVoiceModal}
              aria-label="Voice memo"
              title="Record voice note"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest transition-colors cursor-pointer"
            >
              <span
                className="material-symbols-outlined icon-md"
                aria-hidden="true"
              >
                mic
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onShowToast('All changes saved to Bansify Vault');
              onBack();
            }}
            className="px-4 py-1.5 rounded-full bg-card-mint text-on-card-mint hover:opacity-95 transition-opacity cursor-pointer"
          >
            <span className="font-label text-sm font-semibold">Done</span>
          </button>
        </div>
      </footer>
    </div>
  );
};
