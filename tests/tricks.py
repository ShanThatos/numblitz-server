"""Real tricks copied from the mathgen_models table, chosen to use every directive."""


def trick(name, code, format="auto", units=""):
    return {"name": name, "code": code.strip(), "format": format, "units": units, "rtl": False}


TRICKS = {t["name"]: t for t in [
    trick("multiplying_by_11", r"""
@var n = rand(100, 1000)
@condition n % 10
@question {n} \times 11
@question 11 \times {n}
@answer {n * 11}
@key ["multiplication", sorted([11, n])]
""", "number"),
    trick("adding_subtracting_fractions_add_fraction", r"""
@var d1 = choice([2, 3, 4, 5, 6, 7, 8, 9, 10])
@var d2 = choice([2, 3, 4, 5, 6, 7, 8, 9, 10])
@condition d1 != d2
@var n1 = rand(1, d1)
@var n2 = rand(1, d2)
@condition gcd(n1, d1) == 1 and gcd(n2, d2) == 1
@var f1 = n1 / d1
@var f2 = n2 / d2
@question {f1} + {f2}
@answer {f1 + f2:fraction}
@key ["adding-subtracting-fractions", sorted([f1, f2])]
""", "fraction"),
    trick("foil_multiplying_mixed_numbers_easy", r"""
@var d1 = rand(2, 7)
@var d2 = rand(2, 7)
@var n1 = rand(1, d1)
@var n2 = rand(1, d2)
@var wn1 = choice([i*d2 for i in range(1, 12) if i*d2 < 13])
@var wn2 = choice([i*d1 for i in range(1, 12) if i*d1 < 13])
@var f1 = wn1 + n1 / d1
@var f2 = wn2 + n2 / d2
@condition is_improper(f1, f2)
@question {f1:mixed} \times {f2:mixed}
@answer {f1*f2:mixed}
@key ["multiplication", sorted([f1, f2])]
""", units="(mixed number)"),
    trick("fractions_decimals_percents__d2f", r"""
@var d = rand(2, 13)
@var n = rand(1, d)
@condition gcd(n, d) == 1
@var x = n/d
@question {x:decimal:r}
@answer {x:fraction}
@key ["fdp", x]
""", "fraction", "(fraction)"),
    trick("converting_between_bases_from_base_10", r"""
@var b = rand(2, 10)
@var n = rand(b, min(b**4, 300))
@var bn = PN(int(convert_base(n, b)))
@question {n}
@answer {bn}
@units (base {b})
@key ["convert-bases", [n, b, 10]]
""", "number"),
    trick("comparing_fractions", r"""
@var f1 = rand(2, 20) / rand(2, 20)
@var f2 = rand(2, 20) / rand(2, 20)
@condition f1 != f2 and is_fraction(f1 ,f2)
@condition f1 // 1 == f2 // 1
@condition gcd(f1.den, f2.den) not in (f1.den, f2.den)
@condition abs(f1.num * f2.den - f1.den * f2.num) < 10
@var type = choice(["larger", "smaller"])
@textquestion Which is {type}, ${f1:fraction}$ or ${f2:fraction}$?
@answer {(min, max)[type == "larger"](f1, f2):fraction}
@var choices = [f"{f1:fraction}", f"{f2:fraction}"]
@choices choices
@order choices
@numchoices 2
""", "multiplechoice"),
    trick("prime_numbers_mc", r"""
@var primes = [n for n in range(100) if is_prime(n)]
@var choices = [n for n in range(100) if n % 2 and n % 5 and n not in primes]
@var easychoice = choice([n for n in range(15, 100, 10)])
@var answer = choice(primes)
@textquestion Which of these is a prime number?
@answer {answer}
@choices choices
@choices easychoice
@key ["identify-prime", answer]
""", "multiplechoice"),
    trick("least_common_multiple", r"""
@var a = rand(5, 40)
@var b = rand(5, 40)
@var ans = a * b // gcd(a, b)
@condition abs(a - b) > 1
@condition ans > a and ans > b and ans < 1000
@condition gcd(a, b) > 3 or rand(5) == 0
@question {text("LCM")}({a}, {b})
@answer {ans}
@key ["lcm", sorted([a, b])]
""", "number"),
    trick("roman_numerals_r2a", r"""
@var an = rand(20, 4000)
@var rn = a2r(an)
@condition len(rn) < 8
@textquestion What is {rn} as an arabic numeral?
@answer {an}
@key ["roman-numerals-convert", an]
""", "number"),
    trick("sum_arithmetic_sequence", r"""
@var a = rand(1, 15)
@var b = rand(3, 8)
@var n = rand(5, 8)
@var last = a + b * (n - 1)
@question {a} + {a+b} + \dots + {last}
@var ans = sum(a+b*i for i in range(n))
@answer {ans}
@key ["sum-sequences", [a, last, b]]
""", "number"),
    trick("group_of_two", "@group multiplying_by_11 least_common_multiple"),
]}
