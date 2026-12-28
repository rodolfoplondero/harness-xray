# Contributing

Bug reports, ideas and pull requests are welcome. English is the main language here; issues in Portuguese are fine too.

## Reporting a problem

[Open an issue](https://github.com/rodolfoplondero/harness-xray/issues) with your operating system, Python version, agent and what you expected to see. **Don't attach a `harness.json`**: it holds the full text of your skills, `CLAUDE.md` and memory. Check screenshots for private names too.

For a security flaw, [report it privately](https://github.com/rodolfoplondero/harness-xray/security/advisories/new) instead of opening an issue.

## Setting up

You need Node.js 22 or later and Python 3.11 or later, plus [pipx](https://pipx.pypa.io) for the Python linter.

```bash
git clone https://github.com/rodolfoplondero/harness-xray
cd harness-xray
npm ci
npx playwright install chromium   # or set CHROME to the path of an installed Chrome
```

## Where things are

| Path | What it holds |
| --- | --- |
| `src/scan_harness.py` | The scanner and the local server, using only Python's standard library |
| `src/page.html`, `src/style.css`, `src/js/` | The page |
| `i18n/pt.json` | The Portuguese texts |
| `skills/harness-xray/en` and `pt` | Build output. Don't edit it by hand |
| `tests/` | Tests and the made-up data they use |

## Making a change

1. Create a branch. `main` only takes changes through pull requests.
2. Edit `src/`, with code and comments in English.
3. If you add or change a text on the page or in the scanner, translate it in `i18n/pt.json`. `node tools/build.mjs --list` shows what is missing.
4. Run `npm run build` and commit the changes in `skills/` together with the source.
5. Add or update a test for what you changed.
6. If people will notice the change, add a line under "Unreleased" in [CHANGELOG.md](CHANGELOG.md). If it changes what the READMEs say, update both.

To support another agent, add an entry to the `AGENTS` table in `src/scan_harness.py` and link its documentation in the pull request.

## Before you open a pull request

```bash
npm run check     # skills/ matches src/
npm run lint
npm test
npm run budget    # size and time limits
python3 tests/test_scan.py
python3 tests/test_apps.py
python3 tests/test_agents.py
pipx run ruff==0.16.9 check
pipx run ruff==0.16.9 format --check
```

CI runs the same checks, and tests the scanner on Linux, macOS and Windows. Keep each pull request to one subject, and say what changes for the person using the map and how you tested it.

## Ground rules

- **Simple first.** Prefer less code, and don't add dependencies to the scanner or the page.
- **Reading stays read-only.** Files change only when someone clicks in the local page, and every change can be undone.
- **No secrets.** Never open login files, and keep MCP `env`, `headers`, arguments and URLs out of the scan.
- **Made-up data only.** Tests, examples and screenshots can't come from a real setup.

By contributing, you agree that your work is released under the [MIT license](LICENSE).
