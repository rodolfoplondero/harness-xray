"""Lists the strings of a Python file with the position of each one, for the build to translate."""

import ast
import json
import sys
from pathlib import Path

source = Path(sys.argv[1]).read_text(encoding="utf-8")
found = []


def visit(node, marked=False, context=""):
    if isinstance(node, ast.Call) and getattr(node.func, "id", "") == "T":
        visit(node.args[0], True, node.args[1].value if len(node.args) > 1 else "")
        return
    if isinstance(node, ast.JoinedStr) or isinstance(node, ast.Constant) and isinstance(node.value, str):
        found.append(
            {
                "line": node.lineno - 1,
                "column": node.col_offset,
                "endLine": node.end_lineno - 1,
                "endColumn": node.end_col_offset,
                "text": ast.get_source_segment(source, node),
                "marked": marked,
                "context": context,
            }
        )
        return  # an f-string is translated whole, with the expressions inside
    for child in ast.iter_child_nodes(node):
        visit(child)


visit(ast.parse(source))
print(json.dumps(sorted(found, key=lambda x: (x["line"], x["column"]))))
