---
name: open
description: Opens the live map of this Claude Code harness in the browser.
argument-hint: '[pt]'
disable-model-invocation: true
---

Open the harness map for the person.

1. Use `en`, the official version. Use `pt` only if the person asks for Portuguese, here or in the arguments: `$ARGUMENTS`.
2. Run this in the background, from the project folder, with the chosen language in place of `LANG`:

   ```bash
   python3 "${CLAUDE_PLUGIN_ROOT}/LANG/scan_harness.py" --serve --usage --project .
   ```

   On Windows, use `python` if `python3` is missing. If port 4747 is taken, add `--port` with another number.
3. Read the output and give the person the `http://127.0.0.1` address it prints. Say that the scan only reads, that
   every change in the page is their own action and can be undone, and that they can ask you to stop the server.

If this session runs on a remote machine, the person's browser can't reach that address. Say so, and tell them to run
the plugin in a session on their own computer.

Don't read or summarize the scan's output files: they hold the full text of the person's harness.
