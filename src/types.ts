export type SyncState = 'signed-out' | 'syncing' | 'synced' | 'offline' | 'error';

export type FilterTab =
  | 'All'
  | 'Pinned'
  | 'Product'
  | 'Design'
  | 'Personal'
  | 'Dev'
  | 'Reading'
  | 'Travel'
  | 'Archived'
  | 'Trash';

export type NoteColor =
  | 'peach'
  | 'purple'
  | 'mint'
  | 'blue'
  | 'rose'
  | 'cyan'
  | 'surface';

export type NoteCategory =
  | 'Product'
  | 'Design'
  | 'Personal'
  | 'Dev'
  | 'Reading'
  | 'Travel';

export interface ChecklistItem {
  id: string;
  text: string;
  checked: boolean;
}

export interface CalloutBlock {
  id: string;
  label: string;
  code: string;
  color?: NoteColor;
}

export interface NoteAttachment {
  id: string;
  name: string;
  dataUrl: string;
  caption?: string;
}

export interface VoiceMemo {
  id: string;
  durationSec: number;
  transcript: string;
  timestamp: string;
}

export interface Note {
  id: string;
  title: string;
  category: NoteCategory;
  color: NoteColor;
  icon: string;
  pinned: boolean;
  archived: boolean;
  trashed: boolean;
  locked: boolean;
  checklistTitle?: string;
  checklist: ChecklistItem[];
  body: string;
  callouts: CalloutBlock[];
  tags: string[];
  attachments: NoteAttachment[];
  voiceMemos: VoiceMemo[];
  updatedAt: string;
  updatedTimestamp: number;
}

export interface ColorThemeConfig {
  id: NoteColor;
  label: string;
  bgClass: string;
  textClass: string;
  badgeBgClass: string;
  iconBgClass: string;
  accentTextClass: string;
  hexBg: string;
  hexText: string;
}

export const COLOR_THEMES: Record<NoteColor, ColorThemeConfig> = {
  peach: {
    id: 'peach',
    label: 'Pastel Peach',
    bgClass: 'bg-card-peach',
    textClass: 'text-on-card-peach',
    badgeBgClass: 'bg-on-card-peach/12 text-on-card-peach',
    iconBgClass: 'bg-card-peach text-on-card-peach',
    accentTextClass: 'text-on-card-peach dark:text-card-peach',
    hexBg: '#F3DDC4',
    hexText: '#63380A',
  },
  purple: {
    id: 'purple',
    label: 'Pastel Purple',
    bgClass: 'bg-card-purple',
    textClass: 'text-on-card-purple',
    badgeBgClass: 'bg-on-card-purple/12 text-on-card-purple',
    iconBgClass: 'bg-card-purple text-on-card-purple',
    accentTextClass: 'text-on-card-purple dark:text-card-purple',
    hexBg: '#E8D5FC',
    hexText: '#4B1C80',
  },
  mint: {
    id: 'mint',
    label: 'Pastel Mint',
    bgClass: 'bg-card-mint',
    textClass: 'text-on-card-mint',
    badgeBgClass: 'bg-on-card-mint/12 text-on-card-mint',
    iconBgClass: 'bg-card-mint text-on-card-mint',
    accentTextClass: 'text-on-card-mint dark:text-card-mint',
    hexBg: '#CDEFD8',
    hexText: '#115C2D',
  },
  blue: {
    id: 'blue',
    label: 'Pastel Blue',
    bgClass: 'bg-card-blue',
    textClass: 'text-on-card-blue',
    badgeBgClass: 'bg-on-card-blue/12 text-on-card-blue',
    iconBgClass: 'bg-card-blue text-on-card-blue',
    accentTextClass: 'text-on-card-blue dark:text-card-blue',
    hexBg: '#D3E2FC',
    hexText: '#0D3D7A',
  },
  rose: {
    id: 'rose',
    label: 'Pastel Rose',
    bgClass: 'bg-card-rose',
    textClass: 'text-on-card-rose',
    badgeBgClass: 'bg-on-card-rose/12 text-on-card-rose',
    iconBgClass: 'bg-card-rose text-on-card-rose',
    accentTextClass: 'text-on-card-rose dark:text-card-rose',
    hexBg: '#F6D4E3',
    hexText: '#741945',
  },
  cyan: {
    id: 'cyan',
    label: 'Pastel Cyan',
    bgClass: 'bg-card-cyan',
    textClass: 'text-on-card-cyan',
    badgeBgClass: 'bg-on-card-cyan/12 text-on-card-cyan',
    iconBgClass: 'bg-card-cyan text-on-card-cyan',
    accentTextClass: 'text-on-card-cyan dark:text-card-cyan',
    hexBg: '#CDEAF4',
    hexText: '#0C5166',
  },
  surface: {
    id: 'surface',
    label: 'Tonal Surface',
    bgClass:
      'bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high',
    textClass: 'text-light-on-surface dark:text-dark-on-surface',
    badgeBgClass:
      'bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant',
    iconBgClass: 'bg-card-purple text-on-card-purple',
    accentTextClass: 'text-light-primary dark:text-dark-primary',
    hexBg: '#201E28',
    hexText: '#E6E3EE',
  },
};

export const CATEGORY_DEFAULT_COLOR: Record<NoteCategory, NoteColor> = {
  Product: 'peach',
  Design: 'purple',
  Personal: 'mint',
  Dev: 'blue',
  Reading: 'rose',
  Travel: 'cyan',
};

export const CATEGORY_ICONS: Record<NoteCategory, string> = {
  Product: 'rocket_launch',
  Design: 'palette',
  Personal: 'checklist',
  Dev: 'code',
  Reading: 'format_quote',
  Travel: 'flight_takeoff',
};

export const INITIAL_NOTES: Note[] = [
  {
    id: 'note-roadmap',
    title: 'Bansify v1.1 Roadmap',
    category: 'Product',
    color: 'peach',
    icon: 'rocket_launch',
    pinned: true,
    archived: false,
    trashed: false,
    locked: false,
    checklistTitle: 'Launch milestones',
    checklist: [
      {
        id: 'c-1',
        text: 'Scalloped flower icon kit across header',
        checked: true,
      },
      {
        id: 'c-2',
        text: 'Bansify Mail & Notes expressive UI',
        checked: true,
      },
      {
        id: 'c-3',
        text: 'End-to-end encrypted offline vault sync',
        checked: false,
      },
      {
        id: 'c-4',
        text: 'Release BansifyBrowser-v1.1.0-Release.apk',
        checked: false,
      },
    ],
    body: 'Every module inside the Bansify ecosystem shares the same calm dark canvas, Space Grotesk headings, and tactile 120ms transitions so switching between Browser, Mail, and Notes feels seamless.',
    callouts: [
      {
        id: 'cal-1',
        label: 'Sync endpoint',
        code: 'POST /v1/vault/notes/sync • AES-256-GCM',
        color: 'cyan',
      },
    ],
    tags: ['ui-system', 'mobile', 'made-in-india'],
    attachments: [],
    voiceMemos: [],
    updatedAt: 'Today, 5:14 pm',
    updatedTimestamp: 1765031640000,
  },
  {
    id: 'note-tokens',
    title: 'Design Tokens & Motion',
    category: 'Design',
    color: 'purple',
    icon: 'palette',
    pinned: true,
    archived: false,
    trashed: false,
    locked: false,
    checklistTitle: 'Token verification',
    checklist: [
      {
        id: 'dt-1',
        text: '120ms tactile state-change easing curves',
        checked: true,
      },
      {
        id: 'dt-2',
        text: 'Space Grotesk + Instrument Sans font pairing',
        checked: true,
      },
      {
        id: 'dt-3',
        text: 'Pastel Bento card contrast audit (WCAG AAA)',
        checked: false,
      },
    ],
    body: '120ms tactile state changes, Space Grotesk headers, and pastel Bento color blocking across all modules. Surface containers increment softly from #121118 base to #35333E highest container.',
    callouts: [
      {
        id: 'cal-2',
        label: 'Motion curve',
        code: 'cubic-bezier(0.2, 0, 0, 1) • 120ms ease-out',
        color: 'purple',
      },
    ],
    tags: ['design-tokens', 'bento', 'motion'],
    attachments: [],
    voiceMemos: [],
    updatedAt: 'Yesterday',
    updatedTimestamp: 1764945000000,
  },
  {
    id: 'note-1',
    title: 'Weekend Groceries',
    category: 'Personal',
    color: 'mint',
    icon: 'checklist',
    pinned: false,
    archived: false,
    trashed: false,
    locked: false,
    checklistTitle: 'Market basket',
    checklist: [
      { id: 'wg-1', text: 'Cold brew Arabica beans (Chikmagalur)', checked: true },
      { id: 'wg-2', text: 'Barista oat milk (2 cartons)', checked: false },
      { id: 'wg-3', text: 'Artisanal country sourdough loaf', checked: false },
      { id: 'wg-4', text: 'Fresh organic mint & Valencia oranges', checked: false },
    ],
    body: 'Cold brew beans, oat milk, sourdough, fresh mint... Pick up from the morning farmer market before 9:30 am.',
    callouts: [],
    tags: ['kitchen', 'weekend', 'coffee'],
    attachments: [],
    voiceMemos: [],
    updatedAt: '4 Dec',
    updatedTimestamp: 1764850000000,
  },
  {
    id: 'note-2',
    title: 'OAuth Token Spec',
    category: 'Dev',
    color: 'blue',
    icon: 'code',
    pinned: false,
    archived: false,
    trashed: false,
    locked: false,
    checklistTitle: 'Security hardening',
    checklist: [
      { id: 'oa-1', text: 'Enforce S256 code_challenge_method', checked: true },
      { id: 'oa-2', text: 'Rotate refresh tokens on every exchange', checked: true },
      { id: 'oa-3', text: 'Bind device fingerprint to vault session', checked: false },
    ],
    body: 'PKCE + SHA-256 on accounts.bansify.com. Zero-knowledge token exchange ensures client secrets never touch mobile storage.',
    callouts: [
      {
        id: 'cal-3',
        label: 'Token challenge',
        code: 'BASE64URL-ENCODE(SHA256(ASCII(code_verifier)))',
        color: 'blue',
      },
    ],
    tags: ['security', 'oauth2', 'pkce'],
    attachments: [],
    voiceMemos: [],
    updatedAt: '3 Dec',
    updatedTimestamp: 1764760000000,
  },
  {
    id: 'note-3',
    title: 'Design Principles',
    category: 'Reading',
    color: 'rose',
    icon: 'format_quote',
    pinned: false,
    archived: false,
    trashed: false,
    locked: false,
    checklistTitle: 'Reading reflection',
    checklist: [
      { id: 'dp-1', text: 'Less, but better — Dieter Rams', checked: true },
      { id: 'dp-2', text: 'Honest materials and calm notifications', checked: true },
    ],
    body: 'Good design is as little design as possible — Dieter Rams. Less, but better – because it concentrates on the essential aspects, and the products are not burdened with non-essentials.',
    callouts: [
      {
        id: 'cal-4',
        label: 'Core ethos',
        code: 'Calm technology respects human attention.',
        color: 'rose',
      },
    ],
    tags: ['philosophy', 'dieter-rams', 'minimalism'],
    attachments: [],
    voiceMemos: [],
    updatedAt: '2 Dec',
    updatedTimestamp: 1764670000000,
  },
  {
    id: 'note-4',
    title: 'Jaipur Trip Checklist',
    category: 'Travel',
    color: 'cyan',
    icon: 'flight_takeoff',
    pinned: false,
    archived: false,
    trashed: false,
    locked: false,
    checklistTitle: 'Carry-on essentials',
    checklist: [
      { id: 'jp-1', text: '20,000mAh PD Power bank & braided Type-C cable', checked: true },
      { id: 'jp-2', text: 'Polarized sunglasses & linen overshirts', checked: true },
      { id: 'jp-3', text: 'Offline maps for Amer Fort & Nahargarh', checked: false },
      { id: 'jp-4', text: 'Book dinner at Bar Palladio', checked: false },
    ],
    body: 'Power bank, Type-C cable, sunglasses, offline maps. Early morning departure via Shatabdi Express.',
    callouts: [
      {
        id: 'cal-5',
        label: 'Itinerary route',
        code: 'NDLS → JP • Hawa Mahal • Amber Fort • Blue Pottery',
        color: 'cyan',
      },
    ],
    tags: ['rajasthan', 'travel', 'packing'],
    attachments: [],
    voiceMemos: [],
    updatedAt: '1 Dec',
    updatedTimestamp: 1764580000000,
  },
  {
    id: 'note-5',
    title: 'Bansify Mail IMAP Engine',
    category: 'Dev',
    color: 'blue',
    icon: 'mail',
    pinned: false,
    archived: false,
    trashed: false,
    locked: false,
    checklistTitle: 'Worker threads',
    checklist: [
      { id: 'im-1', text: 'JMAP / IMAP IDLE push multiplexer', checked: true },
      { id: 'im-2', text: 'Local SQLite FTS5 instant thread search', checked: false },
    ],
    body: 'Sub-15ms thread rendering with zero background battery drain using coalesced push sockets.',
    callouts: [
      {
        id: 'cal-6',
        label: 'Index query',
        code: 'SELECT rowid FROM mail_fts WHERE mail_fts MATCH ? LIMIT 25;',
        color: 'blue',
      },
    ],
    tags: ['mail', 'sqlite', 'rust'],
    attachments: [],
    voiceMemos: [],
    updatedAt: '29 Nov',
    updatedTimestamp: 1764410000000,
  },
  {
    id: 'note-6',
    title: 'Scalloped Geometry Math',
    category: 'Design',
    color: 'purple',
    icon: 'shapes',
    pinned: false,
    archived: false,
    trashed: false,
    locked: false,
    checklistTitle: 'SVG path audit',
    checklist: [
      { id: 'sg-1', text: '12-lobe continuous cubic Bezier badge', checked: true },
      { id: 'sg-2', text: 'Adaptive stroke scaling for 18px & 44px', checked: true },
    ],
    body: 'Organic scalloped badges balance the sharp geometric precision of Space Grotesk typography.',
    callouts: [],
    tags: ['svg', 'iconography', 'branding'],
    attachments: [],
    voiceMemos: [],
    updatedAt: '27 Nov',
    updatedTimestamp: 1764240000000,
  },
];

// ---------------------------------------------------------------------------
// Demo-seed detection.
//
// INITIAL_NOTES are the signed-out demo experience. They must NEVER be
// pushed into a real Bansify Account (a fresh device signing in would
// otherwise upload the sample vault to D1). A note counts as an unmodified
// seed only while it is byte-identical to the shipped seed: the moment the
// user edits it (title, body, checklist, pin, archive, trash, timestamp all
// change), it becomes a real note and syncs normally.
// ---------------------------------------------------------------------------
const SEED_INDEX = new Map<string, Note>(INITIAL_NOTES.map((n) => [n.id, n]));

export function isUnmodifiedSeedNote(note: Note): boolean {
  const seed = SEED_INDEX.get(note.id);
  if (!seed) return false;
  return (
    seed.updatedTimestamp === note.updatedTimestamp &&
    seed.title === note.title &&
    seed.body === note.body &&
    seed.category === note.category &&
    seed.color === note.color &&
    seed.icon === note.icon &&
    seed.pinned === note.pinned &&
    seed.archived === note.archived &&
    seed.trashed === note.trashed &&
    seed.locked === note.locked &&
    seed.checklistTitle === note.checklistTitle &&
    JSON.stringify(seed.checklist) === JSON.stringify(note.checklist) &&
    JSON.stringify(seed.callouts) === JSON.stringify(note.callouts) &&
    JSON.stringify(seed.tags) === JSON.stringify(note.tags)
  );
}
