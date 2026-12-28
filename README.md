# harness-xray

[Português](README.pt-BR.md)

A map of everything in the harness of any coding agent, such as Claude Code, Codex, GitHub Copilot, Cursor, Gemini CLI or OpenCode, drawn as a brain or a wheel: skills, commands, plugins, MCP servers, agents, hooks, permissions, settings and memory. It shows what helps, what gets in the way and what each piece costs, and lets you fix it on the spot.

![Brain map: three pieces are picked in turn, and light pulses run from each caller to what it calls](docs/brain-en.gif)

## Install

You need Python 3.11 or later, the oldest version that still gets security fixes; the [newest](https://www.python.org/downloads/) works best. There is nothing else to install. The Python that comes with macOS is older, so Mac users may need to install one. After installing, ask your agent to "open the harness map", or use the command below. It starts a local server and gives you the address of the map.

| Agent | Install | Open with | Checked |
| --- | --- | --- | --- |
| Claude Code | `npx skills add rodolfoplondero/harness-xray -g -a claude-code`, or copy the folder (below) | `/harness-xray`, or ask for it | Not checked yet |
| Codex | `npx skills add rodolfoplondero/harness-xray -g -a codex` | ask for it | Not checked yet |
| GitHub Copilot CLI | `npx skills add rodolfoplondero/harness-xray -g -a github-copilot` | ask for it | Not checked yet |
| Gemini CLI | `gemini skills install https://github.com/rodolfoplondero/harness-xray.git --path skills/harness-xray` | ask for it | Installed |
| OpenCode | `npx skills add rodolfoplondero/harness-xray -g -a opencode` | ask for it | Installed |
| Cursor | `npx skills add rodolfoplondero/harness-xray -g -a cursor` | ask for it | Docs only |
| Cline | `npx skills add rodolfoplondero/harness-xray -g -a cline` | ask for it | Docs only |
| Devin/Windsurf | `npx skills add rodolfoplondero/harness-xray -g -a windsurf` | ask for it | Not checked yet |
| Any other | `npx skills add rodolfoplondero/harness-xray -g`, then pick your agent | ask for it | Copies only |

**Installed** means that the agent's own command line installed it and listed it. No model ran it, because that needs an account in each agent. **Docs only** follows the agent's official documentation. [`skills`](https://github.com/vercel-labs/skills) is a third-party installer that needs Node.js 22.20 and sends anonymous usage data; `DISABLE_TELEMETRY=1` turns that off. **Not checked yet** marks rows that changed when this project became a single skill instead of a plugin.

It is one skill, the `skills/harness-xray` folder. To install it by hand, copy that folder into your agent's skills folder, such as `~/.claude/skills` for Claude Code:

```bash
git clone https://github.com/rodolfoplondero/harness-xray
cp -r harness-xray/skills/harness-xray ~/.claude/skills/
```

An agent in a sandbox may be unable to open a port or read outside the project. Then run it yourself, with no agent at all:

```bash
git clone https://github.com/rodolfoplondero/harness-xray
cd harness-xray/skills/harness-xray/en   # or pt, for Portuguese
python3 scan_harness.py --serve --usage --project ~/dev/my-app
python3 scan_harness.py --repo owner/name -o repo.json   # map a repository, without installing
```

In an agent, the map opens in English. For Portuguese, run `/harness-xray pt` or ask for it.

## What it reads in each agent

The map finds the agents on your machine and in the project by itself. Claude Code isn't required.

| Agent | What enters the map | What stays out |
| --- | --- | --- |
| Claude Code | Everything below, plus usage from transcripts | MDM policies, claude.ai memory |
| Codex | Instructions, skills, agents, plugins, MCPs, hooks, rules, sandbox | Usage |
| GitHub Copilot | Instructions, prompts, skills, agents, plugins, MCPs, hooks, approvals | Usage, organization settings |
| Cursor | Rules, `AGENTS.md`, skills, subagents, commands, MCPs, hooks, local plugins | Rules saved in the app, marketplace plugins, permissions, on/off switches |
| Gemini CLI | `GEMINI.md`, skills, subagents, commands, extensions, MCPs, hooks, policies, approval mode | System settings, files imported by `GEMINI.md`, extensions turned off per folder |
| OpenCode | `AGENTS.md`, `instructions`, skills, agents, commands, plugins, MCPs, permissions, in the version 1 and 2 formats | Remote configuration, `skills` from other folders or URLs |
| Devin/Windsurf | Rules, skills, subagents, workflows, MCPs, hooks, permissions, in `.devin` and `.windsurf` | Devin Cloud plugins and settings |
| Cline | Rules, skills, workflows, hooks, agents, plugins, MCPs and what they auto-approve | Settings and rule switches kept in the app |
| Any other | `AGENTS.md` and `.agents/skills`, plus skills, agents, commands, rules, MCPs and hooks in the agent's own hidden folder, when they follow the common formats | Formats of its own, built-in tools |

Usage counts exist only for Claude Code. Files with login data, such as `oauth_creds.json` or Cline's `providers.json`, are never opened. Outside Claude Code, the reading was checked with made-up files that follow each agent's documentation, not with someone's real setup.

A new agent is one entry in the `AGENTS` table of `src/scan_harness.py`, with no other code.

## What it does

- **Map**: at rest it shows only the pieces. Zoom in or pick one to see its lines. When you pick one, waves of light pulses run from each piece to the ones it calls or acts on, and each wave leaves and arrives together. Every plugin, agent and MCP has an icon, chosen by its name.
- **Map shape**: a brain or a wheel, with one slice per area, sized by how many pieces it holds. The page remembers your choice.
- **Scope**: show everything, only your own pieces or only the project's, on the map, the cards, the list, the score and the findings. The clean-up plan always covers the whole harness. A dot marks project pieces. Pieces from plugins, your account, your organization or the app itself show only under All.
- **Disabled pieces**: they stay on the map and the cards, in gray and without lines, and add nothing to the cost or the score. Their sheet says how to turn them back on. The Disabled filter hides them from the map, the cards, the list and the search, and the page remembers your choice.
- **Every agent on one map**: filter by app. The score, costs and findings are always for one app. Files that several apps read show up once.
- **Cards**: the same harness as a floor plan, with one card per area: total, most used pieces, what to review and which areas it links to.
- **Dark theme**: the page follows your system. The button in the header switches between light and dark and remembers your choice.
- **Role sheet**: what each skill or agent does, when it steps in and when it stays out, taken from its own file. Anything the file leaves out shows as "Not stated". The split is keyword-based. At the top are the actions for that piece: delete, disable, enable again or simulate its removal.
- **Agents**: a gallery with one robot per agent. The accessory shows the subject and glasses mark the reviewers.
- **How it interacts**: opening a piece shows the original passage behind each connection, both ways. Tap a passage to open the full text there.
- **Wave**: climbs the map while it is being generated or updated, lighting the pieces and connections it crosses. The new map appears below it.
- **Health score**: 0 to 100, with the points each problem costs. The criteria are this tool's own, so use the score to compare your harness with itself.
- **Problems**: the score first, then every problem, from the one that costs the most points to the ones that only warn. Open one to see its pieces, which stand out on the map, and what the agent will be told to do. Strong points and most used skills open below.
- **Problems as a table**: the same problems with their areas, pieces and what each correction brings in score and tokens. Tick the ones you want in the plan. The page remembers your choice.
- **Diagnosis**: one list, split into Fix, Review and Cost. Structure, duplicates, name conflicts and risk are closed sections at the end, and a section with nothing in it is left out.
- **Duplicates and conflicts**: repeated texts and similar descriptions from different sources, and pieces with the same name, with the one Claude Code really uses.
- **Cost and use**: fixed tokens per session against the calls in your transcripts.
- **Simulation**: mark pieces and see tokens, score and what mentions them before you remove anything.
- **Clean-up plan**: add any problem to the plan, in Problems or in Diagnosis. A bar at the foot of the page shows what the plan would bring and copies one prompt, ready for the agent to fix them. It tells the agent to confirm each problem, keep a copy of each file and ask once before it deletes, turns off or renames anything. Plan also lists what to remove, ordered by gain. You apply it item by item and can undo each one.
- **Prompt test**: type a request and see which skills compete for it. It estimates by shared words; the model's choice may differ.
- **Risk audit**: hooks that access the network, broad permissions, unpinned packages. It is a heuristic: a clean result doesn't guarantee safety.
- **Structure errors**: pieces that call something missing or turned off, circular delegation, skills nobody can call, orphan skills and reviewers that can write. It is a heuristic and doesn't count towards the score.
- **What changed**: hooks, MCPs, plugin pieces and everything else that changed outside the map since you last marked it as seen. It can't tell who made the change.
- **Repository check**: type `owner/name` and see the pieces, cost, risks and names you already use before you install a plugin. Nothing is installed or run.
- **Profiles**: named sets of plugins that you turn on and off at once.
- **Card**: an image of your brain with the score, without names or texts.

![Zooming into the map: callers send pulses to the code-review skill](docs/connections-en.gif)

![The map turns from a brain into a wheel, with one slice per area](docs/wheel-en.gif)

![Cards view: pulses run between each area and the center](docs/cards-en.gif)

![The whole page: map, health score and weak points](docs/map-en.png)

![Clean-up plan with the expected gain in tokens and score](docs/clean-up-en.png)

## Safety

- The scan only reads. Files change only when you click in the local page.
- Edits, deletions and moves keep a copy in `~/.claude-trash`, and you can undo them. Profiles live in `~/.claude-profiles.json`.
- The server listens on `127.0.0.1` and refuses other hosts, other origins and requests without the page's token. `--read-only` turns editing off. On a shared machine, use it: another local user can reach the same port.
- The scan reaches the network only when you ask for a repository: it downloads a temporary copy from `codeload.github.com`, reads the text files and deletes it.
- `~/.claude-history.json` holds names and salted digests of your pieces, to notice changes. No texts, commands or addresses.
- MCP `env`, `headers`, arguments and URLs never enter the scan. Values that look like secrets become `[hidden]`, but no filter is perfect.
- **Review a `harness.json` before you share it.** It holds the full text of your skills, `CLAUDE.md` and memory.

It can't see organization policies sent by MDM, memory kept in claude.ai or each app's internal prompt.

## Development

```bash
npm ci
npm run build     # writes en and pt, in skills/harness-xray, from src/
npm run lint
npm test          # set CHROME to use an installed Chrome
npm run budget    # size and time limits, with 800 made-up skills
python3 tests/test_scan.py
python3 tests/test_apps.py
python3 tests/test_agents.py
node tools/screenshots.mjs  # README images
node tools/gifs.mjs         # README animations, needs ffmpeg
```

English is the official version of the page, the scanner and this document; Portuguese is a second option. The source is in English. `i18n/pt.json` holds the Portuguese texts, and the build fails if one is missing. Don't edit the `en` and `pt` folders in `skills/harness-xray` by hand.

CI runs these checks on every push. The scanner is tested on Linux, macOS and Windows. The security job scans the whole history for secrets, runs the bandit rules, ESLint and `npm audit`, and CodeQL runs while the repository is public.

All test data and screenshots are made up.

See [CONTRIBUTING.md](CONTRIBUTING.md) to propose a change and [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

## License

[MIT](LICENSE). The page embeds Alegreya Sans, under the [SIL Open Font License](src/fonts-OFL.txt).
