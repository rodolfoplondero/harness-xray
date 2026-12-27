---
name: harness-xray
description: Opens a live map of the coding agent's harness in the browser, with a health score, risk audit and clean-up plan. Use when asked to see, audit or clean up the harness, its skills, MCPs, hooks or rules.
user-invocable: false
---

Open the harness map for the person. It covers every coding agent found on the machine and in the project.

1. Use `en`, the official version. Use `pt` only if the person asks for Portuguese.
2. Find the folder that holds this `SKILL.md`. Run the scanner in it in the background, from the project folder, with
   that folder in place of `SKILL_DIR` and the chosen language in place of `LANG`:

   ```bash
   python3 "SKILL_DIR/LANG/scan_harness.py" --serve --usage --project .
   ```

   It needs Python 3.11 or later and nothing else. If it says that Python is too old, look for a newer one on the
   machine, such as `python3.15` or `uv run --python 3.15`. If there is none, tell the person and don't install one
   without asking. On Windows, use `python` if `python3` is missing. If port 4747 is
   taken, add `--port` with another number.
3. Read the output and give the person the `http://127.0.0.1` address it prints. Say that the scan only reads, that
   every change in the page is their own action and can be undone, and that they can ask you to stop the server.

If you can't leave a command running in the background, or a sandbox blocks the port or the folders outside the
project, give the person the command with the full path, to run in their own terminal.

If this session runs on a remote machine, the person's browser can't reach that address. Say so, and tell them to run
it on their own computer.

Don't read or summarize the scan's output files: they hold the full text of the person's harness.
