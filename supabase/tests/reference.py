"""Prints what the Python engine in src/ makes when its random choices come from a repeatable stream.

problems_test.ts feeds the same stream to the TypeScript engine and expects the same problems.
"""

import contextlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "tests")]

import mathgen.gen.generate as generate
import mathgen.math.evalfuncs.rand as rand
from mathgen.gen.mathproblem import MathProblemModel
from tricks import TRICKS

PROBLEMS = 60
QUIZZES = 5


class Stream:
    """Stands in for Python's random module. problems_test.ts has the same generator."""

    state = 0

    def Random(self, seed=None):
        return self

    def seed(self, seed):
        self.state = seed

    def below(self, n):
        self.state = (self.state * 1103515245 + 12345) % 2**31
        return (self.state >> 8) % n

    def randrange(self, start, stop=None, step=1):
        numbers = range(start) if stop is None else range(start, stop, step)
        return numbers[self.below(len(numbers))]

    def choice(self, items):
        # Questions come from a set, so their order means nothing. The new engine sorts them.
        if all(isinstance(x, str) for x in items):
            items = sorted(items)
        return items[self.below(len(items))]

    def sample(self, items, count):
        items = sorted(items)
        for i in range(count):
            j = i + self.below(len(items) - i)
            items[i], items[j] = items[j], items[i]
        return items[:count]


stream = Stream()
generate.random = stream
rand.random = stream


def problem_dicts(problems):
    return [p.model_dump() for p in problems]


def main():
    result = {}
    for name, trick in TRICKS.items():
        code = trick["code"]
        names = code.split()[1:] if code.startswith("@group") else [name]
        models = [MathProblemModel(**TRICKS[n]) for n in names]
        problems, quizzes = [], []
        for seed in range(1, PROBLEMS + 1):
            stream.seed(seed)
            problems.append(generate.MathProblemGenerator(models[0], 1).generate())
        for seed in range(1, QUIZZES + 1):
            stream.seed(seed)
            quizzes.append(problem_dicts(generate.MathProblemGenerator.generate_multiple(models, 20, 1)))
        result[name] = {
            "tricks": [TRICKS[n] for n in names],
            "problems": problem_dicts(problems),
            "quizzes": quizzes,
        }
    return result


# The engine prints its progress, which must not mix with the result.
with contextlib.redirect_stdout(sys.stderr):
    output = main()
print(json.dumps(output))
