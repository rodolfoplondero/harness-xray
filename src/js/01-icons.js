/* ---- Icons: our own 24 × 24 drawings, strokes only. None uses the brand of a service ---- */
const ICON = {
  agent: 'M5 9H19V19H5ZM12 9V4M9 13V15M15 13V15',
  bolt: 'M13 2L5 14H11L10 22L19 10H13Z',
  book: 'M12 6C9 4 5 4 3 5V19C5 18 9 18 12 20C15 18 19 18 21 19V5C19 4 15 4 12 6ZM12 6V20',
  calendar: 'M4 6H20V20H4ZM4 11H20M8 3V7M16 3V7',
  chart: 'M4 4V20H20M9 16V11M13 16V7M17 16V13',
  chat: 'M3 5H21V16H11L6 21V16H3Z',
  check: 'M4 12L10 18L20 6',
  cloud: 'M7 18C1 18 2 10 7 11C8 4 17 5 17 11C23 11 22 18 17 18Z',
  code: 'M8 6L2 12L8 18M16 6L22 12L16 18',
  coin: 'M3 12A9 9 0 1 0 21 12A9 9 0 1 0 3 12M15 9C13 7 9 8 9.5 10.5C10 13 15 11.5 15 14C15 17 10 16.5 9 15M12 6V18',
  config: 'M4 7H20M4 17H20M9 4V10M15 14V20',
  diagram: 'M9 3H15V8H9ZM3 16H9V21H3ZM15 16H21V21H15ZM12 8V12M6 16V12H18V16',
  doc: 'M6 3H14L19 8V21H6ZM9 12H16M9 16H16',
  eye: 'M2 12C6 5 18 5 22 12C18 19 6 19 2 12ZM9 12A3 3 0 1 0 15 12A3 3 0 1 0 9 12',
  flag: 'M5 21V4H18L15 8L18 12H5',
  folder: 'M3 6H10L12 9H21V19H3Z',
  gauge: 'M3 18A9 9 0 1 1 21 18M12 17L16 10',
  globe: 'M3 12A9 9 0 1 0 21 12A9 9 0 1 0 3 12M3 12H21M12 3C7 8 7 16 12 21C17 16 17 8 12 3',
  hook: 'M14 3V15C14 21 6 21 6 15V13M10 6H18',
  layers: 'M12 3L21 8L12 13L3 8ZM3 13L12 18L21 13',
  mail: 'M3 6H21V18H3ZM3 7L12 13L21 7',
  mcp: 'M9 3V8M15 3V8M6 8H18V12C18 18 6 18 6 12ZM12 17V21',
  memory: 'M4 6C4 2 20 2 20 6V18C20 22 4 22 4 18ZM4 6C4 10 20 10 20 6M4 12C4 16 20 16 20 12',
  pen: 'M4 20L5 15L16 4L20 8L9 19ZM13 7L17 11',
  permission: 'M12 3L20 6V12C20 17 16 20 12 21C8 20 4 17 4 12V6Z',
  person: 'M8 7A4 4 0 1 0 16 7A4 4 0 1 0 8 7M4 21C4 14 20 14 20 21',
  phone: 'M7 3H17V21H7ZM11 18H13',
  plugin: 'M4 8L12 3L20 8V16L12 21L4 16ZM4 8L12 12L20 8M12 12V21',
  search: 'M4 10A6 6 0 1 0 16 10A6 6 0 1 0 4 10M15 15L21 21',
  loop: 'M20 12A8 8 0 1 1 17 6M17 2V6H13',
  scale: 'M12 3V20M7 20H17M4 7H20M4 7L1 14H7ZM20 7L17 14H23Z',
  star: 'M12 2L15 9L22 9.5L16.5 14L18.5 21L12 17L5.5 21L7.5 14L2 9.5L9 9Z',
  skill: 'M12 3L14 10L21 12L14 14L12 21L10 14L3 12L10 10Z',
  slides: 'M3 5H21V16H3ZM12 16V21M8 21H16',
  sound: 'M4 10V14M8 6V18M12 3V21M16 7V17M20 10V14',
  table: 'M4 5H20V19H4ZM4 10H20M4 14.5H20M10 5V19',
  text: 'M4 6H20M4 11H20M4 16H13',
  tool: 'M4 6L10 12L4 18M12 18H20',
};
// the name decides the icon: the first matching rule wins; with no rule, the icon of the type
const NAMED = [
  [/^re-/, 'loop'],
  [/review|critique|audit/, 'eye'],
  [/grader|score|rating/, 'star'],
  [/comparator|compare/, 'scale'],
  [/\bplan/, 'flag'],
  [/mail|outlook/, 'mail'],
  [/calendar|agenda/, 'calendar'],
  [/sheet|excel|xlsx|csv|airtable/, 'table'],
  [/slide|powerpoint|pptx|keynote/, 'slides'],
  [/drive\b|dropbox|filesystem|files|workspace/, 'folder'],
  [/finan|money|stripe|payment|invoice|bank/, 'coin'],
  [/draw|diagram|mermaid|miro|architect|system-design/, 'diagram'],
  [/chart|visuali|dataviz|analy|metric/, 'chart'],
  [/figma|canva|design|sketch|brand/, 'pen'],
  [/eleven|audio|voice|speech|music|sound|video/, 'sound'],
  [/slack|discord|teams|telegram|whatsapp|chat|caveman/, 'chat'],
  [/docs?\b|docx|pdf|notion|notes|document/, 'doc'],
  [/browser|chrome|playwright|puppeteer|web|fetch/, 'globe'],
  [/memory|postgres|sqlite|supabase|database|redis|mongo/, 'memory'],
  [/device|widget|android|iphone|mobile/, 'phone'],
  [/remote|cloud|aws|azure|vercel/, 'cloud'],
  [/artifact/, 'layers'],
  [/tick|todo|task|linear|jira|asana|productiv/, 'check'],
  [/learn|context7|research/, 'book'],
  [/search|explore|debug/, 'search'],
  [/human|people|profile/, 'person'],
  [/writ|style|copy|prose|text/, 'text'],
  [/token|optimiz|performance|speed/, 'gauge'],
  [/superpower/, 'bolt'],
  [/status|config|setup/, 'config'],
  [/engineer|code|git|develop|implement/, 'code'],
];
const BADGE = /^(plugin|agent|mcp)$/; // pieces recognized by their icon, even with the whole map on screen
const iconOf = n => {
  if (n.type === 'core') return '';
  // agents: the last part of the name counts, and the subject instead of the eye, which becomes glasses on the robot
  const agent = n.type === 'agent',
    name = n.name
      .split(agent ? /[:/]/ : ':')
      .pop()
      .toLowerCase(),
    named =
      /^(plugin|agent|mcp|skill|command|workflow)$/.test(n.type) &&
      NAMED.find(([rule, icon]) => rule.test(name) && !(agent && icon === 'eye'));
  return named
    ? named[1]
    : ICON[n.type]
      ? n.type
      : { command: 'tool', workflow: 'diagram', style: 'text' }[n.type];
};
const drawn = {};
const glyph = name => (drawn[name] ??= new Path2D(ICON[name]));
const icon = n =>
  n.icon
    ? `<svg class="ic${n.off ? ' off' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n.icon]}"/>${ours(n) ? '<circle class="pj" cx="21" cy="3" r="3.5"/>' : ''}</svg>`
    : '';
