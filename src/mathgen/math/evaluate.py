import ast
import random
import threading

from .evalfuncs.all import EVALFUNCS
from .precise_num import PN

GIVEN_GLOBALS = {
    "PN": PN,
} | EVALFUNCS

RAND_SEED_LOCK = threading.Lock()


def evaluate_expression(expr_str: str, vars={}, seed=None):
    global GIVEN_GLOBALS, RAND_SEED_LOCK
    globals = {**GIVEN_GLOBALS, **vars}  # type: ignore
    expr = ast.parse(expr_str, mode="eval")
    expr = ast.fix_missing_locations(rewrite_constants().visit(expr))
    with RAND_SEED_LOCK:
        random.seed(seed)
        result = eval(compile(expr, "<trick>", "eval"), globals)
    return result


def as_f_string(text: str) -> str:
    """The code of an f-string: only the words between the {parts} are taken as they are."""
    parts = []
    i = 0
    while i < len(text):
        if text[i] in "{}" and text[i : i + 2] == text[i] * 2:
            parts.append(text[i : i + 2])
            i += 2
        elif text[i] != "{":
            parts.append({"\\": "\\\\", '"': '\\"'}.get(text[i], text[i]))
            i += 1
        else:
            start = i
            depth = 0
            quote = ""
            while i < len(text):
                if quote:
                    quote = "" if text[i] == quote else quote
                elif text[i] in "'\"":
                    quote = text[i]
                else:
                    depth += (text[i] == "{") - (text[i] == "}")
                i += 1
                if not depth:
                    break
            parts.append(text[start:i])
    return f'f"{"".join(parts)}"'


class rewrite_constants(ast.NodeTransformer):
    def visit_Constant(self, node: ast.Constant):
        if isinstance(node.value, int | float):
            return ast.parse(f"PN({node.value})", mode="eval").body
        return node


# poetry run python -m src.mathgen.math.evaluate
if __name__ == "__main__":
    expressions = [
        "23",
        "-42",
        "5 + 8",
        "3 + 5 * 8",
        "range(5)",
        "[x for x in range(5) if x % 2]",
    ]
    for expr in expressions:
        print(expr, "=", evaluate_expression(expr))
