from fractions import Fraction
from functools import wraps
from typing import Literal, Optional

# A longer decimal than this would not fit in a problem.
MAX_REPEATING_DIGITS = 100

WRAPPED_FUNCS = {
    "add": None,
    "sub": None,
    "mul": None,
    "truediv": None,
    "floordiv": None,
    "mod": None,
    "divmod": lambda x: (PN(x[0]), PN(x[1])),
    "pow": None,
    "pos": None,
    "neg": None,
    "abs": None,
    "int": int,
    "ceil": None,
    "floor": None,
    "round": None,
    "trunc": None,
    "eq": bool,
    "ne": bool,
    "lt": bool,
    "le": bool,
    "gt": bool,
    "ge": bool,
    "copy": None,
    "deepcopy": None,
    "bool": bool,
    "hash": int,
}


def add_fraction_methods(cls):
    def make_wrapper(func_name, func_return_type):
        @wraps(getattr(Fraction, func_name))
        def func(self, *args, **kwargs):
            args = [arg._frac if isinstance(arg, PN) else arg for arg in args]
            result = getattr(self._frac, func_name)(*args, **kwargs)
            if func_return_type is None:
                return cls(result)
            return func_return_type(result)

        return func

    for func_name, func_return_type in WRAPPED_FUNCS.items():
        func_name = f"__{func_name}__"
        setattr(cls, func_name, make_wrapper(func_name, func_return_type))
    return cls


# Precise Number
@add_fraction_methods
class PN:
    def __init__(self, num: int | float | Fraction = 0, den: int = 1):
        # The code of a trick has decimals such as 2.5, which are exact.
        self._frac = Fraction(repr(num)) if isinstance(num, float) else Fraction(num, den)

    @property
    def num(self):
        return self._frac.numerator

    @property
    def den(self):
        return self._frac.denominator

    @property
    def is_integer(self):
        return self.den == 1

    @property
    def is_fraction(self):
        return not self.is_integer

    @property
    def is_proper(self):
        return self.is_fraction and abs(self.num) < self.den

    @property
    def is_improper(self):
        return self.is_fraction and not self.is_proper

    @property
    def is_repeating(self):
        den = self.den
        for prime in (2, 5):
            while den % prime == 0:
                den //= prime
        return den != 1

    def __index__(self):
        if not self.is_integer:
            raise ValueError("only integers can be converted to an index")
        return self.num

    def __format__(self, spec: str):
        if spec == "price":
            spec = "integer" if self.is_integer else "money"
        elif spec == "simple":
            spec = "integer" if self.is_integer else "fraction"
        options = None
        if ":" in spec:
            spec, options = spec.split(":", 1)
        return self.as_latex(format=spec, options=options)  # type: ignore

    def as_latex(
        self,
        format: Optional[
            Literal[
                "integer", "fraction", "mixed", "decimal", "all", "comma", "money"
            ]
        ] = None,
        options: Optional[str] = None,
    ):
        if not format:
            format = (
                "integer"
                if self.is_integer
                else "mixed"
                if self.is_improper
                else "fraction"
            )
        sign = "-" if self.num < 0 else ""
        num, den = abs(self.num), self.den
        outputs = []
        if self.is_integer and format in ("integer", "all"):
            outputs.append(f"{sign}{num}")
        if self.is_fraction and format in ("fraction", "all"):
            outputs.append(rf"{sign}\frac{{{num}}}{{{den}}}")
        if self.is_improper and format in ("mixed", "all"):
            outputs.append(rf"{sign}{num // den or ""}\frac{{{num % den}}}{{{den}}}")

        if self.is_integer and format == "comma":
            outputs.append(f"{self.num:,}")
        if format == "money":
            outputs.append(self.as_money())

        if format == "decimal":
            options = options or ""
            if options.isdecimal():
                outputs.append(self.as_rounded_decimal(int(options)))
            elif options in ("", "r"):
                outputs.append(self.as_decimal(repeating=options == "r"))
            else:
                raise ValueError(f"invalid decimal format {options!r}")

        if not outputs:
            raise ValueError(f"invalid format {repr(format)} for {repr(self)}")

        distinct_outputs = []
        for output in outputs:
            if output not in distinct_outputs:
                distinct_outputs.append(output)

        return ",".join(distinct_outputs)

    def as_decimal(self, repeating: bool = False):
        """Every digit. One that never ends needs `repeating`, which marks the digits that repeat."""
        is_repeating = self.is_repeating
        if is_repeating and not repeating:
            raise ValueError(f"{self!r} never ends as a decimal, so use decimal:r or decimal:3")

        whole, rest = divmod(abs(self.num), self.den)
        # Long division. The digits repeat once a remainder comes back.
        seen = {}
        digits = ""
        while rest and rest not in seen:
            if is_repeating and len(digits) == MAX_REPEATING_DIGITS:
                raise ValueError(f"{self!r} takes too many digits to repeat")
            seen[rest] = len(digits)
            digit, rest = divmod(rest * 10, self.den)
            digits += str(digit)
        if rest:
            start = seen[rest]
            digits = rf"{digits[:start]}\overline{{{digits[start:]}}}"

        sign = "-" if self.num < 0 else ""
        if not digits:
            return f"{sign}{whole}"
        return f"{sign}{whole or ''}.{digits}"

    def as_money(self):
        """Always two places. A part of a cent is a mistake in the trick."""
        cents = self._frac * 100
        if cents.denominator != 1:
            raise ValueError(f"{self!r} is not a whole number of cents")
        digits = f"{abs(cents.numerator):02}"
        sign = "-" if self.num < 0 else ""
        return f"{sign}{digits[:-2]}.{digits[-2:]}"

    def as_rounded_decimal(self, places: int):
        """Halves round away from zero."""
        scale = 10**places
        size = (abs(self.num) * scale * 2 + self.den) // (self.den * 2)
        return PN(-size if self.num < 0 else size, scale).as_decimal()

    def __str__(self):
        return self.as_latex()

    def __repr__(self):
        if self.den == 1:
            return f"PN({self.num})"
        return f"PN({self.num}, {self.den})"


# poetry run python -m src.mathgen.math.precise_num
if __name__ == "__main__":
    # print(PN(2))
    # print(PN(2) + PN(5))

    # print(PN(13) / PN(3))
    # print(PN(13) // PN(3))

    # print(eval(repr(PN(5, 3))))

    # print((PN(-15) / PN(10)).as_decimal(5))
    print(PN(1, 7).as_decimal(repeating=True))
    pass
