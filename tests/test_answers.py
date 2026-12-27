"""Works each answer out again from the question text, without the server's own math code."""

import math
import re
from fractions import Fraction

import pytest
from mathgen.gen.generate import MathProblemGenerator
from mathgen.gen.mathproblem import MathProblemModel
from tricks import TRICKS

ROMAN = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100, "D": 500, "M": 1000}


def number(latex):
    """Read a whole number, fraction or mixed number."""
    match = re.fullmatch(r"(\d+)?(?:\\frac\{(\d+)\}\{(\d+)\})?", latex.strip().strip("$"))
    assert match and match[0], f"unreadable number {latex!r}"
    whole, num, den = match.groups()
    return Fraction(int(whole or 0)) + (Fraction(int(num), int(den)) if num else 0)


def numbers(text):
    return [int(x) for x in re.findall(r"\d+", text)]


def repeating_decimal(latex):
    match = re.fullmatch(r"\$(\d*)\.(\d*)(?:\\overline\{(\d+)\})?\$", latex)
    assert match, f"unreadable decimal {latex!r}"
    whole, fixed, repeat = match.groups()
    value = Fraction(int(whole or 0)) + Fraction(int(fixed or 0), 10 ** len(fixed))
    if repeat:
        value += Fraction(int(repeat), (10 ** len(repeat) - 1) * 10 ** len(fixed))
    return value


def roman(text):
    values = [ROMAN[c] for c in text]
    return sum(-v if v < max(values[i:]) else v for i, v in enumerate(values))


def chosen(p):
    return p.choices[ord(p.answer) - ord("A")]


def check_product(p):
    a, b = p.question.strip("$").split(r"\times")
    assert number(p.answer) == number(a) * number(b)


def check_fraction_sum(p):
    a, b = p.question.strip("$").split("+")
    assert number(p.answer) == number(a) + number(b)


def check_decimal(p):
    assert number(p.answer) == repeating_decimal(p.question)


def check_base(p):
    assert int(p.answer.strip("$"), numbers(p.units)[0]) == numbers(p.question)[0]


def check_compare(p):
    a, b = (number(x) for x in re.findall(r"\$(.+?)\$", p.question))
    assert number(chosen(p)) == (max if "larger" in p.question else min)(a, b)
    assert len(p.choices) == 2


def check_prime(p):
    primes = [c for c in p.choices if number(c) > 1 and all(number(c) % i for i in range(2, int(number(c))))]
    assert primes == [chosen(p)]
    assert len(set(p.choices)) == 5


def check_lcm(p):
    assert number(p.answer) == math.lcm(*numbers(p.question))


def check_roman(p):
    assert number(p.answer) == roman(re.search(r"What is (\w+) as", p.question)[1])


def check_series(p):
    first, second, last = numbers(p.question)
    assert number(p.answer) == sum(range(first, last + 1, second - first))


def check_cost(p):
    if p.format == "money":
        seven, price = numbers(p.question)
        assert p.answer == f"${seven * price}.00$"
    else:
        assert p.answer == f"${7 * numbers(p.question)[0]}$"


def check_list(p):
    prices = [int(x.replace(",", "")) for x in re.findall(r"\\\$([\d,]+\d)", p.question)]
    assert len(set(prices)) == 5
    assert Fraction(p.answer.strip("$")) == Fraction(prices[0] + prices[-1], 4)
    assert re.fullmatch(r"\$\d*\.\d\d\$", p.answer)


def check_half(p):
    assert number(p.answer) == Fraction(numbers(p.question)[0], 2)
    assert p.any_form


def check_with_ways(p):
    if "off" in p.question:
        price, off = numbers(p.question)
        total = Fraction(price * (100 - off), 100)
    else:
        total = Fraction(numbers(p.question)[0] * 11, 10)
    assert Fraction(p.answer.strip("$")) == total
    assert (p.format, p.units) == (("number", "") if total.denominator == 1 else ("money", r"\frac{1}{2} cents"))


def check_signs(p):
    digits, sign = re.match(r"Bo's number is \$(\d+)_4 (\+|-|\\times) 2\.5\$", p.question).groups()
    n = int(digits, 4)
    total = {"+": n + Fraction(5, 2), "-": n - Fraction(5, 2), r"\times": n * Fraction(5, 2)}[sign]
    answer = p.answer.strip("$")
    assert (-number(answer[1:]) if answer.startswith("-") else number(answer)) == total
    assert ('"less"' if n < 9 else '"more"') in p.question


CHECKS = {
    "test_with_ways": check_with_ways,
    "test_cost": check_cost,
    "test_half": check_half,
    "multiplying_by_11": check_product,
    "test_add_fractions": check_fraction_sum,
    "test_multiply_mixed": check_product,
    "test_repeating_decimal": check_decimal,
    "test_to_base": check_base,
    "test_compare": check_compare,
    "test_find_prime": check_prime,
    "test_list": check_list,
    "test_lcm": check_lcm,
    "test_roman": check_roman,
    "test_series": check_series,
    "test_signs_and_text": check_signs,
}


def test_every_trick_has_a_check():
    assert set(CHECKS) == {name for name, t in TRICKS.items() if not t["code"].startswith("@group")}


@pytest.mark.parametrize("name", CHECKS)
def test_answers_are_correct(name):
    model = MathProblemModel(**TRICKS[name])
    for seed in range(300):
        problem = MathProblemGenerator(model, seed).generate()
        try:
            CHECKS[name](problem)
        except AssertionError as e:
            raise AssertionError(f"seed {seed}: {problem!r}") from e
