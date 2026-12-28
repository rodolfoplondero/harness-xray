# Changelog

The main changes in each version. Versions follow [Semantic Versioning](https://semver.org).

## Unreleased

- Filter to show or hide disabled pieces.
- New layout: one bar at the top with four tabs, and the filters under the map.
- Every problem in one list. Open one to see its pieces on the map and the instruction for the agent.
- The same problems as a table, with what each correction brings in score and tokens.
- Each piece shows at the top what can be done with it: delete, disable, enable again or simulate its removal.
- The plan stays at the foot of the page, with its gain and a button to copy the prompt.
- A wave that climbs the map and lights its connections takes the place of the radar while the map loads or updates.

## [1.0.0](https://github.com/rodolfoplondero/harness-xray/releases/tag/v1.0.0) - 2026-12-28

First release.

- Map of the harness as a brain, a wheel or cards, with the original passage behind each connection.
- Reads Claude Code, Codex, GitHub Copilot, Cursor, Gemini CLI, OpenCode, Devin/Windsurf, Cline and other agents that follow the common formats.
- Health score and diagnosis: broken declarations, duplicates, name conflicts, structure errors and signs of risk.
- Clean-up plan that shows the gain first and becomes one prompt for your agent. Changes made in the page can be undone.
- Scope filter for your own or the project's pieces, followed by the map, the score and the findings.
- Repository check before you install something.
- Light and dark themes, in English and Portuguese.
- Installs as a single skill and needs Python 3.11 or later.

Before this release the project was a plugin, first called `brain-harness`. Its versions, up to 1.9.0, came before this 1.0.0.
