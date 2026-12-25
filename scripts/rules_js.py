"""Read js/rules.js from Python, so no rule number is ever typed twice.

rules.js is a plain JavaScript object literal (no expressions or functions),
which only differs from JSON in having comments, unquoted keys, single quotes
and trailing commas. This converts those four things and parses the result.
"""

import json
import re
from pathlib import Path

RULES_PATH = Path(__file__).resolve().parent.parent / "js" / "rules.js"

_TOKEN = re.compile(
    r"""
      (?P<comment> //[^\n]* | /\*.*?\*/ )
    | (?P<string>  '(?:\\.|[^'\\])*' | "(?:\\.|[^"\\])*" )
    | (?P<number>  -?\d+(?:\.\d+)? )
    | (?P<word>    [A-Za-z_]\w* )
    | (?P<punct>   [{}\[\]:,] )
    | (?P<space>   \s+ )
    | (?P<other>   . )
    """,
    re.VERBOSE | re.DOTALL,
)


def load_rules(path=RULES_PATH):
    """Return the RULES object from rules.js as a Python dict."""
    source = Path(path).read_text(encoding="utf-8")
    marker = "export const RULES ="
    start = source.find(marker)
    if start < 0:
        raise ValueError(f"'{marker}' not found in {path}")

    out = []      # JSON fragments
    depth = 0
    for match in _TOKEN.finditer(source, start + len(marker)):
        kind, text = match.lastgroup, match.group()
        if kind in ("comment", "space"):
            continue
        if kind == "string":
            out.append(json.dumps(text[1:-1].replace("\\'", "'")))
        elif kind == "number":
            out.append(text)
        elif kind == "word":
            if text in ("true", "false", "null"):
                out.append(text)
            else:
                out.append(json.dumps(text))  # an unquoted object key
        elif kind == "punct":
            if text in "}]" and out and out[-1] == ",":
                out.pop()  # drop a trailing comma
            out.append(text)
            if text in "{[":
                depth += 1
            elif text in "}]":
                depth -= 1
                if depth == 0:
                    break
        else:
            line = source.count("\n", 0, match.start()) + 1
            raise ValueError(
                f"{path} line {line}: {text!r} is not allowed. rules.js must "
                "hold only plain values (no maths or function calls)."
            )
    return json.loads("".join(out))
