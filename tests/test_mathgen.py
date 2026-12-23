import pytest
from mathgen.gen.generate import MathProblemGenerator
from mathgen.gen.mathproblem import MathProblemModel
from mathgen.math.evaluate import evaluate_expression
from mathgen.math.precise_num import PN
from pydantic import ValidationError
from tricks import TRICKS


@pytest.mark.parametrize("value, spec, expected", [
    (PN(6, 3), "", "2"),
    (PN(-3, 4), "", r"-\frac{3}{4}"),
    (PN(7, 4), "", r"1\frac{3}{4}"),
    (PN(7, 4), "fraction", r"\frac{7}{4}"),
    (PN(1, 8), "decimal", ".125"),
    (PN(1, 6), "decimal:r", r".1\overline{6}"),
    (PN(1, 7), "decimal:r", r".\overline{142857}"),
])
def test_number_formats(value, spec, expected):
    assert format(value, spec) == expected


@pytest.mark.parametrize("expression, expected", [
    ("1 / 3 + 1 / 6", PN(1, 2)),
    ("2 ** 10", PN(1024)),
    ("gcd(12, 18)", PN(6)),
    ("lcm(4, 6)", PN(12)),
    ("is_prime(97) and not is_prime(91)", True),
    ("a2r(1994)", "MCMXCIV"),
    ("convert_base(10, 2)", "1010"),
    ("sum(range(5))", PN(10)),
])
def test_expressions(expression, expected):
    assert evaluate_expression(expression) == expected


def test_invalid_directive_is_rejected():
    with pytest.raises(ValidationError):
        MathProblemModel(name="bad", code="@nonsense 1")


def test_impossible_condition_raises():
    model = MathProblemModel(name="bad", code="@condition 1 == 2\n@question 1\n@answer 1")
    with pytest.raises(RuntimeError):
        MathProblemGenerator(model, 1).generate()


@pytest.mark.parametrize("amount", [1, 2, 3, 10, 50])
def test_generates_the_requested_amount(amount):
    model = MathProblemModel(**TRICKS["multiplying_by_11"])
    problems = MathProblemGenerator.generate_multiple([model], amount, 1)
    assert len(problems) == amount
    assert len({str(p.key) for p in problems}) == amount
