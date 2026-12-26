"""Lista as strings de um arquivo Python com a posição de cada uma, para o build traduzir."""

import ast
import json
import sys
from pathlib import Path

source = Path(sys.argv[1]).read_text(encoding="utf-8")
found = []


def visit(node):
    if isinstance(node, ast.JoinedStr) or isinstance(node, ast.Constant) and isinstance(node.value, str):
        found.append(
            {
                "line": node.lineno - 1,
                "column": node.col_offset,
                "endLine": node.end_lineno - 1,
                "endColumn": node.end_col_offset,
                "text": ast.get_source_segment(source, node),
            }
        )
        return  # um f-string é traduzido inteiro, com as expressões dentro
    for child in ast.iter_child_nodes(node):
        visit(child)


visit(ast.parse(source))
print(json.dumps(sorted(found, key=lambda x: (x["line"], x["column"]))))
