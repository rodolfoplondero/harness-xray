# harness-xray

[Português](README.pt-BR.md)

A map of everything in your Claude Code, Codex and GitHub Copilot harness, drawn as a brain or a wheel: skills, commands, plugins, MCP servers, agents, hooks, permissions, settings and memory. It shows what helps, what gets in the way and what each piece costs, and lets you fix it on the spot.

![Brain map: three pieces are picked in turn, and light pulses run from each caller to what it calls](docs/brain-en.gif)

## Install

In Claude Code:

```
/plugin marketplace add rodolfoplondero/harness-xray
/plugin install harness-xray@harness-xray
```

Then run `/harness-xray:open`. Claude starts a local server and gives you the address of the map.

You need Python 3.9 or later. There is nothing else to install, and the plugin adds about 20 tokens to each session.

The map opens in English. For the Portuguese version, run `/harness-xray:open pt`.

To run it without the plugin, clone the repository:

```bash
python3 plugin/en/scan_harness.py --serve --usage --project ~/dev/my-app
python3 plugin/en/scan_harness.py --repo owner/name -o repo.json   # map a repository, without installing
```

## What it does

- **Map**: at rest it shows only the pieces. Zoom in or pick one to see its lines. When you pick one, waves of light pulses run from each piece to the ones it calls or acts on, and each wave leaves and arrives together. Every plugin, agent and MCP has an icon, chosen by its name.
- **Map shape**: a brain or a wheel, with one slice per area, sized by how many pieces it holds. The page remembers your choice.
- **Scope**: show everything, only your own pieces or only the project's, on the map, the cards and the list. A dot marks project pieces. Pieces from plugins, your account, your organization or the app itself show only under All.
- **Codex and GitHub Copilot**: when they are on your machine or in the project, their pieces join the map. Filter by app; the score, costs and findings are always for one app. Files that several apps read show up once.
- **Cards**: the same harness as a floor plan, with one card per area: total, most used pieces, what to review and which areas it links to.
- **Role sheet**: what each skill or agent does, when it steps in and when it stays out, taken from its own file. Anything the file leaves out shows as "Not stated". The split is keyword-based.
- **Agents**: a gallery with one robot per agent. The accessory shows the subject and glasses mark the reviewers.
- **How it interacts**: opening a piece shows the original passage behind each connection, both ways. Tap a passage to open the full text there.
- **Radar**: sweeps the screen while the map is being generated or updated.
- **Health score**: 0 to 100, with the points each problem costs. The criteria are this tool's own, so use the score to compare your harness with itself.
- **Duplicates and conflicts**: repeated texts and similar descriptions from different sources, and pieces with the same name, with the one Claude Code really uses.
- **Cost and use**: fixed tokens per session against the calls in your transcripts.
- **Simulation**: mark pieces and see tokens, score and what mentions them before you remove anything.
- **Clean-up plan**: what to remove, ordered by gain. You apply it item by item and can undo each one.
- **Action plan**: add the problems you want to solve and copy one prompt, ready for the agent to fix them. It tells the agent to confirm each problem, keep a copy of each file and ask once before it deletes, turns off or renames anything.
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

It can't see organization policies sent by MDM, memory kept in claude.ai or each app's internal prompt. Reading Codex's `config.toml` needs Python 3.11 or later.

## Development

```bash
npm ci
npm run build     # writes plugin/en and plugin/pt from src/
npm run lint
npm test          # set CHROME to use an installed Chrome
npm run budget    # size and time limits, with 800 made-up skills
python3 tests/test_scan.py
python3 tests/test_apps.py
node tools/screenshots.mjs  # README images
node tools/gifs.mjs         # README animations, needs ffmpeg
```

English is the official version of the page, the scanner and this document; Portuguese is a second option. The source and its comments are still in Portuguese. `i18n/en.json` holds the English texts, and the build fails if one is missing. Don't edit `plugin/en` or `plugin/pt` by hand.

CI runs these checks on every push. The scanner is tested on Linux, macOS and Windows. The security job scans the whole history for secrets, runs the bandit rules, ESLint and `npm audit`, and CodeQL runs while the repository is public.

All test data and screenshots are made up.

## License

[MIT](LICENSE). The page embeds Alegreya Sans, under the [SIL Open Font License](src/fonts-OFL.txt).
