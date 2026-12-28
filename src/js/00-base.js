const $ = i => document.getElementById(i),
  KEY = 'harness-graph-v1',
  cv = $('cv'),
  c = cv.getContext('2d'),
  root = document.documentElement;
const esc = s => String(s ?? '').replace(/[&<>"']/g, x => '&#' + x.charCodeAt() + ';');
// marks a word as interface text for tools/build.mjs; the second argument tells apart two translations
const T = text => text;
const calm = matchMedia('(prefers-reduced-motion:reduce)'),
  narrow = matchMedia('(max-width:860px)');

const SCOPE = {
  user: T('user'),
  project: T('project'),
  local: 'local',
  account: T('account'),
  managed: 'organization',
};
const LOBES = {
  frontal: {
    name: 'Frontal lobe',
    what: 'Skills and commands',
    why: 'plans: how to do each thing',
    types: ['skill', 'command'],
    at: [240, 92],
    d: 'M500 58C400 44 270 76 190 156C110 231 78 326 106 394C134 446 236 448 312 414C356 368 408 336 466 320C484 250 476 168 500 58Z',
    s: 'M210 206C260 186 270 236 320 216M150 326C200 296 230 346 280 321M340 116C330 166 380 176 370 226M330 336C350 296 390 306 410 266',
  },
  parietal: {
    name: 'Parietal lobe',
    what: 'MCP connectors',
    why: 'senses: links the outside world',
    types: ['mcp'],
    at: [650, 66],
    d: 'M516 58C610 56 700 91 768 146C746 210 737 262 740 326C660 304 570 302 482 316C492 248 492 168 516 58Z',
    s: 'M560 116C590 156 560 196 600 226M650 126C640 176 700 186 690 236M530 276C580 256 610 292 660 270',
  },
  occipital: {
    name: 'Occipital lobe',
    what: 'Agents and workflows',
    why: 'observes: other points of view',
    types: ['agent', 'workflow'],
    at: [848, 510],
    d: 'M782 160C860 213 912 298 906 388C902 446 868 480 818 486C780 478 757 440 754 400C746 320 757 238 782 160Z',
    s: 'M800 260C830 280 820 320 860 335M790 400C820 380 840 410 870 400',
  },
  callosum: {
    name: 'Corpus callosum',
    what: 'Plugins',
    why: 'unites: pieces that arrive together',
    types: ['plugin'],
    at: [620, 332],
    d: 'M326 432C362 382 420 348 482 335C580 318 680 322 738 344C748 362 748 388 732 402C690 380 600 374 520 388C452 400 420 426 392 466C364 486 318 468 326 432Z',
    s: '',
  },
  thalamus: {
    name: 'Thalamus',
    what: 'Settings',
    why: 'adjusts: sets how the whole works',
    types: ['config', 'style'],
    at: [590, 412],
    d: 'M474 446C530 402 650 394 712 418C740 436 728 474 688 488C620 512 520 520 474 502C450 488 454 460 474 446Z',
    s: '',
  },
  amygdala: {
    name: 'Amygdala',
    what: 'Permissions',
    why: "protects: what is and isn't allowed",
    types: ['permission'],
    at: [176, 552],
    d: 'M190 474C226 448 292 452 314 486C324 512 292 528 258 527C216 525 174 504 190 474Z',
    s: '',
  },
  temporal: {
    name: 'Temporal lobe',
    what: 'Memory',
    why: 'remembers: context across sessions',
    types: ['memory'],
    at: [270, 632],
    d: 'M336 520C360 506 400 516 440 520C540 540 640 520 720 494C752 484 776 492 792 504C740 552 652 572 582 602C492 642 380 650 318 612C280 586 286 540 336 520Z',
    s: 'M352 560C430 545 490 570 560 540M420 605C500 590 560 560 640 545',
  },
  cerebellum: {
    name: 'Cerebellum',
    what: 'Native tools',
    why: 'executes: coordinates movement',
    types: ['tool'],
    at: [800, 716],
    d: 'M656 588C712 560 794 534 862 530C902 550 902 616 862 663C814 710 730 713 684 680C654 656 642 618 656 588Z',
    s: 'M682 608C750 583 806 568 880 568M678 638C750 623 814 608 886 604M704 672C760 663 814 648 866 640',
  },
  brainstem: {
    name: 'Brainstem',
    what: 'Hooks',
    why: 'reflex: acts without the model deciding',
    types: ['hook'],
    at: [556, 742],
    d: 'M556 632C586 620 614 608 640 598C626 638 646 674 672 692C678 720 680 748 676 776L590 776C594 732 582 682 556 632Z',
    s: '',
  },
};
const TYPE = {
  core: 'Model',
  plugin: 'Plugin',
  skill: 'Skill',
  command: 'Command',
  mcp: 'MCP connector',
  memory: 'Memory',
  agent: T('Agent'),
  tool: 'Native tool',
  hook: 'Hook',
  permission: 'Permissions',
  config: 'Setting',
  style: 'Output style',
  workflow: 'Workflow',
};
const KIND = {
  contains: T('contains'),
  references: 'uses',
  triggers: T('triggers'),
  governs: 'governs',
  declares: T('declares'),
  usage: 'followed by',
  core: T('calls', 'link'),
};
const NOTE = {
  remote: 'Served by a remote server. There is no local file.',
  app: 'Built into the app. There is no local file.',
  memory: 'Memory from your claude.ai account. The path is from there, not from this disk.',
  subagent: "Prompt the skill hands to a subagent. It doesn't show in Claude Code's agent list.",
  missing:
    "Shows up in the usage history, but the scan didn't find the file. It may have been deleted, belong to another project or be built into Claude Code.",
  native:
    "The license of this Anthropic skill doesn't allow copying its text here. It is in the file shown, and local mode (--serve) opens it.",
  file: 'To read the full text here, load harness.json with the button beside the page title.',
};
const lobeOf = {},
  PATH = {};
for (const k in LOBES) {
  PATH[k] = [new Path2D(LOBES[k].d), new Path2D(LOBES[k].s)];
  for (const t of LOBES[k].types) lobeOf[t] = k;
}
const CORE = [424, 484];
