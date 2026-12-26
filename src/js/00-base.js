const $ = i => document.getElementById(i),
  KEY = 'harness-graph-v1',
  cv = $('cv'),
  c = cv.getContext('2d'),
  root = document.documentElement;
const esc = s => String(s ?? '').replace(/[&<>"']/g, x => '&#' + x.charCodeAt() + ';');
const calm = matchMedia('(prefers-reduced-motion:reduce)'),
  narrow = matchMedia('(max-width:860px)');

const SCOPE = {
  user: 'usuário',
  project: 'projeto',
  local: 'local',
  account: 'conta',
  managed: 'organização',
};
const LOBES = {
  frontal: {
    name: 'Lobo frontal',
    what: 'Skills e comandos',
    why: 'planeja: como fazer cada coisa',
    types: ['skill', 'command'],
    at: [215, 56],
    port: { x: 352, y: 372 },
    d: 'M500 58C400 44 270 76 190 156C110 231 78 326 106 394C134 446 236 448 312 414C356 368 408 336 466 320C484 250 476 168 500 58Z',
    s: 'M210 206C260 186 270 236 320 216M150 326C200 296 230 346 280 321M340 116C330 166 380 176 370 226M330 336C350 296 390 306 410 266',
  },
  parietal: {
    name: 'Lobo parietal',
    what: 'Conectores MCP',
    why: 'sente: liga o mundo externo',
    types: ['mcp'],
    at: [680, 56],
    port: { x: 610, y: 292 },
    d: 'M516 58C610 56 700 91 768 146C746 210 737 262 740 326C660 304 570 302 482 316C492 248 492 168 516 58Z',
    s: 'M560 116C590 156 560 196 600 226M650 126C640 176 700 186 690 236M530 276C580 256 610 292 660 270',
  },
  occipital: {
    name: 'Lobo occipital',
    what: 'Agentes e workflows',
    why: 'observa: outros pontos de vista',
    types: ['agent', 'workflow'],
    at: [880, 146],
    port: { x: 770, y: 330 },
    d: 'M782 160C860 213 912 298 906 388C902 446 868 480 818 486C780 478 757 440 754 400C746 320 757 238 782 160Z',
    s: 'M800 260C830 280 820 320 860 335M790 400C820 380 840 410 870 400',
  },
  caloso: {
    name: 'Corpo caloso',
    what: 'Plugins',
    why: 'une: peças que chegam juntas',
    types: ['plugin'],
    at: [268, 462],
    port: { x: 560, y: 352 },
    d: 'M326 432C362 382 420 348 482 335C580 318 680 322 738 344C748 362 748 388 732 402C690 380 600 374 520 388C452 400 420 426 392 466C364 486 318 468 326 432Z',
    s: '',
  },
  talamo: {
    name: 'Tálamo',
    what: 'Configurações',
    why: 'ajusta: define como o conjunto funciona',
    types: ['config', 'style'],
    at: [590, 500],
    port: { x: 590, y: 462 },
    d: 'M474 446C530 402 650 394 712 418C740 436 728 474 688 488C620 512 520 520 474 502C450 488 454 460 474 446Z',
    s: '',
  },
  amigdala: {
    name: 'Amígdala',
    what: 'Permissões',
    why: 'protege: o que pode e o que não pode',
    types: ['permission'],
    at: [118, 512],
    port: { x: 292, y: 490 },
    d: 'M190 474C226 448 292 452 314 486C324 512 292 528 258 527C216 525 174 504 190 474Z',
    s: '',
  },
  temporal: {
    name: 'Lobo temporal',
    what: 'Memória',
    why: 'lembra: contexto entre sessões',
    types: ['memory'],
    at: [270, 650],
    port: { x: 430, y: 548 },
    d: 'M336 520C360 506 400 516 440 520C540 540 640 520 720 494C752 484 776 492 792 504C740 552 652 572 582 602C492 642 380 650 318 612C280 586 286 540 336 520Z',
    s: 'M352 560C430 545 490 570 560 540M420 605C500 590 560 560 640 545',
  },
  cerebelo: {
    name: 'Cerebelo',
    what: 'Tools nativas',
    why: 'executa: coordena o movimento',
    types: ['tool'],
    at: [850, 700],
    port: { x: 690, y: 600 },
    d: 'M656 588C712 560 794 534 862 530C902 550 902 616 862 663C814 710 730 713 684 680C654 656 642 618 656 588Z',
    s: 'M682 608C750 583 806 568 880 568M678 638C750 623 814 608 886 604M704 672C760 663 814 648 866 640',
  },
  tronco: {
    name: 'Tronco',
    what: 'Hooks',
    why: 'reflexo: age sem o modelo decidir',
    types: ['hook'],
    at: [528, 736],
    port: { x: 628, y: 640 },
    d: 'M556 632C586 620 614 608 640 598C626 638 646 674 672 692C678 720 680 748 676 776L590 776C594 732 582 682 556 632Z',
    s: '',
  },
};
const TYPE = {
  core: 'Modelo',
  plugin: 'Plugin',
  skill: 'Skill',
  command: 'Comando',
  mcp: 'Conector MCP',
  memory: 'Memória',
  agent: 'Agente',
  tool: 'Tool nativa',
  hook: 'Hook',
  permission: 'Permissões',
  config: 'Configuração',
  style: 'Estilo de resposta',
  workflow: 'Workflow',
};
const KIND = {
  contains: 'contém',
  references: 'usa',
  triggers: 'dispara',
  governs: 'regula',
  declares: 'declara',
  usage: 'seguido por',
  core: 'aciona',
};
const NOTE = {
  remoto: 'Servido por um servidor remoto. Não há arquivo local.',
  app: 'Embutido no app. Não há arquivo local.',
  memoria: 'Memória da sua conta no claude.ai. O caminho é de lá, não do disco.',
  subagente: 'Prompt que a skill entrega a um subagente. Não aparece na lista de agentes do Claude Code.',
  sumido:
    'Aparece no histórico de uso, mas o scan não achou o arquivo. Pode ter sido apagado, ser de outro projeto ou vir embutido no Claude Code.',
  nativa:
    'A licença desta skill da Anthropic não permite copiar o texto para cá. Ele está no arquivo indicado, e o modo local (--serve) o abre.',
  arquivo: 'Para ler o texto completo aqui, carregue o harness.json no fim da página.',
};
const lobeOf = {},
  PATH = {};
for (const k in LOBES) {
  PATH[k] = [new Path2D(LOBES[k].d), new Path2D(LOBES[k].s)];
  for (const t of LOBES[k].types) lobeOf[t] = k;
}
const CORE = [424, 484];
