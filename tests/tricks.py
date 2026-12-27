"""Made-up tricks that use every directive."""


def trick(name, code, format="auto", units=""):
    return {"name": name, "code": code.strip(), "format": format, "units": units, "rtl": False}


TRICKS = {t["name"]: t for t in [
    # launch.py asks for a trick with this name when it checks a new version.
    trick("multiplying_by_11", r"""
@var x = rand(1, 500)
@condition x != 11
@question {x} \times 11
@question 11 \times {x}
@answer {11 * x}
@key ["elevens", x]
""", "number"),
    trick("test_add_fractions", r"""
@var p = rand(1, 7) / 7
@var q = rand(1, 5) / 5
@question {p} + {q}
@answer {p + q:fraction}
@key ["fractions", sorted([p, q])]
""", "fraction"),
    trick("test_multiply_mixed", r"""
@var p = choice([w + 1 / 2 for w in range(1, 9) if w % 3])
@var q = choice([w + 1 / 3 for w in range(1, 9) if w % 2])
@condition is_improper(p, q, p * q)
@question {p:mixed} \times {q:mixed}
@answer {p*q:mixed}
@key ["mixed", sorted([p, q])]
""", units="(mixed number)"),
    trick("test_repeating_decimal", r"""
@var x = rand(1, 11) / 11
@question {x:decimal:r}
@answer {x:fraction}
@key ["decimals", x]
""", "fraction", "(fraction)"),
    trick("test_to_base", r"""
@var to = choice([3, 5, 7])
@var x = rand(10, 90)
@question {x}
@answer {PN(int(convert_base(x, to)))}
@units (base {to})
@key ["bases", [x, to]]
""", "number"),
    trick("test_compare", r"""
@var x = rand(1, 9) / 9
@var y = rand(1, 8) / 8
@condition x != y
@var word = choice(["larger", "smaller"])
@textquestion Which is {word}, ${x:fraction}$ or ${y:fraction}$?
@answer {max(x, y) if word == "larger" else min(x, y):fraction}
@var both = [f"{x:fraction}", f"{y:fraction}"]
@choices both
@order both
@numchoices 2
""", "multiplechoice"),
    trick("test_find_prime", r"""
@var right = choice([x for x in range(30) if is_prime(x)])
@textquestion Which of these is a prime number?
@answer {right}
@choices [x for x in range(4, 30) if not is_prime(x)]
@choices 1
@key ["primes", right]
""", "multiplechoice"),
    trick("test_cost", r"""
@var price = rand(2, 9)
@var kind = choice(["cost", "count"])
@var asked = f"how much do 7 cost at {price} dollars each?" if kind == "cost" else f"how many are {price} sevens?"
@textquestion {asked}
@format {"money" if kind == "cost" else "number"}
@answer {7 * price}{".00" if kind == "cost" else ""}
@key ["cost", [kind, price]]
""", "number"),
    trick("test_half", r"""
@var x = rand(1, 30)
@question {x} \div 2
@answer {x / 2}
@key ["half", x]
"""),
    trick("test_lcm", r"""
@var x = rand(2, 30)
@var y = rand(2, 30)
@condition x < y or rand(4) == 0
@question {text("LCM")}({x}, {y})
@answer {lcm(x, y)}
@key ["multiples", [x, y]]
""", "number"),
    trick("test_roman", r"""
@var x = rand(1, 400)
@textquestion What is {a2r(x)} as an arabic numeral?
@answer {x}
@key ["roman", x]
""", "number"),
    trick("test_series", r"""
@var step = rand(2, 5)
@var terms = [step * i for i in range(1, 9)]
@question {terms[0]} + {terms[1]} + \dots + {terms[7]}
@answer {sum(terms)}
""", "number"),
    trick("test_list", r"""
@var data = sample(range(1000, 9000, 25), 5)
@var ends = data[:1] + data[-1:]
@textquestion What do the first and the last of \${join([f"{x:comma}" for x in data], ", \$")} cost together, divided by 4?
@answer {sum(ends) / 4:money}
@key ["list", data[1:]]
""", "money"),
    trick("test_signs_and_text", r"""
@var sign = choice(["+", "-", "\\times"])
@var n = rand(2, 60)
@var digits = convert_base(n, 4)
@textquestion Bo's number is ${digits}_4 {"\\times" if sign == "\\times" else sign} 2.5$, and {{\it Al's}} is {'"less"' if n < 9 else "\"more\""}. What is Bo's?
@var m = 1 * int(convert_base(digits, 4, 10))
@given digits, sign, m
@text Bo's number is ${digits}_4 {sign} 2.5$, and {{\it Al's}} is {less}. What is Bo's?
@answer {m + 2.5 if sign == "+" else m - 2.5 if sign == "-" else m * 2.5:simple}
@units {"Bo's" if sign == "+" else ""}
@key ["signs", [m, sign]]
""", "fraction"),
    # The Python engine makes these problems too, but only the Edge Function solves them.
    trick("test_with_ways", r"""
# A sale, or the tax on a price
@var kind = choice(["sale", "tax"])
@var price = rand(10, 200, 5)
@var off = choice([10, 25, 50])
@textquestion {"A bike" if kind == "sale" else "A tent"} costs ${price}$ dollars{f". What does it cost at ${off}$% off?" if kind == "sale" else ", plus 10% sales tax. What is the total?"}
@key [kind, [price, off]]

@read sale(price, off) with kind = "sale"
@read taxed(price, 10) with kind = "tax"
@var total = price * 11 / 10 if kind == "tax" else price * (100 - off) / 100
@condition is_integer(total * 100)
@answer {total:price}
@units {"" if is_integer(total) else f"{1 / 2:simple} cents"}
@format {"number" if is_integer(total) else "money"}
@plain kind == "sale" and off == 50
@drawing A tag that says {price} dollars.
@draw text (0, 0), f"{price} dollars"

@way kind == "tax"
@step Add a tenth.
@math ${price} + {price / 10:price} = {total:price}$

@way
@step Pay {100 - off}%.
@if total > 20
  @math That is more than $20$
@else
  @math That is not much
@end
""", "money"),
    trick("group_of_two", "@group multiplying_by_11 test_lcm"),
]}
