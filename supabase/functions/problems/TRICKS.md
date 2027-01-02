# The trick language

How a trick's code is written. `generator.ts` reads it, `ways.ts` its solutions, `figure.ts` its drawings and `language.ts` its expressions, a small part of Python. The code of real tricks is secret: the examples here are made up.

A trick is one text, read from top to bottom:

```text
# How the numbers are picked
@var a = rand(20, 100)
@var b = rand(3, 10)
@condition a % 10
@question {a} \times {b}

# The problem itself. Everything below knows only the numbers named here
@read times(a, b)
@answer {a * b}

# How to solve it
@plain a < 30
@way b == 5
@step Halve {a}, then write a zero.
...
@way
@step Split {a} into tens and ones.
...
```

- `@read` hands over the numbers. A problem that we made brings its own, and nothing is read from its text. The same line finds them in a problem that somebody typed, or that was saved without them, so a trick has one solution for both. The patterns are those of the search (Kinds of questions below): `a` stands for a whole number, and `any a` or a capital letter for any number. `with` adds what the pattern leaves out, from the text: `question`, `units` and `numbers`, the whole numbers in it from left to right, without their signs: `@read compare(any a, any b) with word = "larger" if "larger" in question else "smaller"` When no line above picks a `word`, it is always read from the text, and only the ways know it. A trick that asks several kinds of questions has a @read for each. One that can be worked out without the text says which kind it is, and the first that agrees with the picked numbers counts: `@read sale(price, off) with kind = "sale"` `@read taxed(price, tax) with kind = "tax"`
- `@given a, b, word` hands over the same without a pattern, for questions in words that `question.ts` can't read. Then `@text` lines say how the question is written, so that its numbers are found in its text too: `@text What is {a}% of {b}?` finds numbers and words, and `{list:list}` finds numbers with commas between. A question that only tests ask always has its numbers, so it needs no @text.
- `@way` says when a way fits. The first that does is used. See Ways below.
- `@plain` says which problems are plain schoolwork, where only the answer helps.
- `@draw` and `@drawing` make a drawing that belongs to the question: see Drawings below.
- `test` is where the steps are for: "number sense" (quizzes too), "general math" or "choices", which makes the wrong choices of general math. Those are made for plain problems too.
- `@wrong [n - 1, 2 * n]` lists numbers that someone could really get, for the choices of general math. Without it, `contest/choices.ts` takes them from the work and from small slips, and some of those can be easy to rule out, such as 40 ducks among 30 animals. It stands below the ways. The numbers of the first @wrong are taken first, and the right answer may be among them.

## Ways

The lines that say how to solve a trick's problems.

```text
@step Take {x} from {b}.     a step in words
@math ${b} - {x} = {b - x}$  its work, each line on its own
@lines [f"${i}$" for i in range(x)]      the same, for a number of lines that changes
@by times_11 {x} \times 111 = {x * 111}      work that another topic teaches, in place of @math. That
                             topic's own steps come along, one level deep
@section by_111              this way belongs to that section of the topic's page, and gets its name in
                             place of the topic's title
@sofar __[{x}]               the answer's boxes so far, as in a lesson of numblitz-app
@name Regular way            starts another solution. The first one has the trick's title, unless
                             it starts with a @name too. Without a name when it isn't the trick
@var x = 100 - a
@condition a < 100           without it, this way doesn't fit
@if x > 9                    lines for some problems only. @else is optional
@else
@end
```

A step or a line without any text is left out, and so is a solution without steps.

## Drawings

The drawing that goes with a question. A trick describes it with the numbers of the problem, below its @read or @given, so the drawing always fits the question:

```text
@drawing A right triangle with legs of {a} in and {b} in.
@draw outline (0, 0), (a, 0), (0, b)
@draw corner (a, 0), (0, 0), (0, b)
@draw side (0, 0), (a, 0), f"{a} in"
```

- `@drawing` says in words what can be seen, for people who can't see it. It must be enough to answer the question, but must not give the answer. It also tells two drawings apart.
- `@draw` adds one thing. Points are (x, y), and y goes up. The numbers can have any size: the app makes the whole drawing fit. ("from", p, 30, 5) is the point 5 away from p in the direction 30°, and ("meet", p, 40, q, 120) is where the ways from p and q in these directions cross. Letters, dots and marks always have the size of the text around the question, so only their places are given. A text can have math between dollar signs. `@draw each side [((0, 0), (a, 0), "x"), …]` draws one for each item of a list, also of none.

```text
line p, q, …           through these points. Also `thin`, `thick` and `dashed`
ray p, q               thick, with an arrow at q. `arrows p, q` is thin, with an arrow at both ends
outline p, q, r, …     a closed shape
shaded p, q, r, …      its inside. More lists of points make holes in it: `shaded [p, …], [q, …]`.
                       ("circle", p, radius) and ("pie", p, radius, from, to) work like a list too
circle p, radius
arc p, radius, from, to    counterclockwise, in degrees. 0 is to the right, 90 is up
dot p, …               `ring p, …` are empty dots
corner p, q, r         the mark of a right angle at q
angle p, q, r, "40°"   the arc of the angle at q, and what is written in it. A number after that is
                       the radius of the arc in letters, so that arcs side by side look different
marks p, q, 2          small strokes on a line. Lines with the same number of them are equally long
side p, q, "x"         a label beside the middle of a line, on the right of the way from p to q
name p, "A", 90        a label close to a point, in that direction. Without it: away from the middle
text p, "x"            a label with its middle there
size 14, 8             how wide and high it can be, in letters. Without it 13 and 8
turn 90                turns everything around, counterclockwise, while the letters stay upright. So
                       `@drawing` must not say what is at the bottom or on the left
```

The app draws it: `lib/figure` in numblitz-app, on the screen and on paper. An app that is older than that must not get such a question. The numbers of a new kind of thing need a newer `FIGURES`.

## Kinds of questions

`question.ts` turns a typed problem into a kind with its numbers, such as `times(32, 25)`. Most kinds are named for what they ask, and these need an explanation:

- `to_smaller(5, 12)` is 5 feet in inches, and `to_bigger(60, 12)` is 60 inches in feet.
- Also `to_smaller` and `to_bigger`: 5 dozen are `to_smaller(5, 12)`.
- The kind names what is given: `triangle_area_base_height(8, 5)`, `rectangle_perimeter_area_side(96, 12)`.
- What the name of a solid says: `solid_prism(8)` has a base with 8 sides, `solid_regular(20)` has 20 faces, and a cube is `solid_cube(4)`.
- `chance(5, 36)` is 5 of 36, and `odds(3, 5)` is 3 to 5.
- `telescope(1, 2, 7)` is 1/(1×3) + 1/(3×5) + 1/(5×7).
- `endless(8, 1/2)` is 8 + 4 + 2 + … without an end.
- `fibonacci_series(3, 4, 47, 76)` is 3 + 4 + 7 + 11 + … + 47 + 76, where each number is the sum of the two before it.
- `absolute(2, -14, 8)` is |2x − 14| = 8, and `absolute_integers(2, -14, 8, 1)` is |2x − 14| ≤ 8, without the 1 for <.
- `alternating(1, 2, 25)` is 1 − 2 + 3 − 4 + … + 25.
- `equilateral_perimeter(24)` asks for the area.
- The kind says what is given: `right_triangle_leg_hypotenuse(10, 26)`.
- `line(3, -4, 24)` is the line 3x − 4y = 24.
- `vertex(2, -12, 5)` is the vertex of y = 2x² − 12x + 5.
- `between(-33, 4, -9, 55, 0, 1)` is −33 < 4x − 9 ≤ 55. The last two are 1 where equal is allowed.
- `letters_power(3, 2, 1, 3)` is (3a²b)³, and `letters_times(3, 2, 1, 4, 1, 3)` is 3a²b × 4ab³.
- `coins(13, 33, 17, 55)` is quarters, dimes, nickels and pennies.
- `proportion(q, r, p)` has the answer q × r ÷ p, and `equation(a, b, c, d)` is ax + b = cx + d.
- `sale(80, 25)` is 80 at 25% off, and `before_sale(60, 25)` is what cost 60 after that.
- `interest(600, 4, 18)` is simple interest on 600 at 4% for 18 months.
- `share(40, 5, 3)` is the part of whoever gets 5 of every 8, and `share_gap(16, 5, 3)` when one gets 16 more.
- `closing(170, 40, 45)`, `apart(210, 60, 45)` and `pulling_away(60, 70, 50)` are a distance and two speeds.
- `system(3, 2, 25, 2, 3, 20, 3)` is 3x + 2y = 25 and 2x + 3y = 20. The last is 1 for x, 2 for y and 3 for x + y.
- `two_kinds(20, 10, 25, 275)` is 20 things for 275. The ones asked for are 10 each, and the others 25.
- `expand(2, 3, 1, -5)` is (2x + 3)(x − 5), and `expand_square(3, -5)` is (3x − 5)².
- `roots_sum(3, 8, -1, 50)` is 3√8 − √50.
- `median(6, 13, 16)` is of 6 numbers with 13 and 16 in the middle. The others have the smallest and the largest.

Each rule of a trick in `trick_search` has a `match`, such as `times(a, 25)`, and conditions in the trick language that use its names. Its rank is 1 for a trick made for such numbers, 2 for one that helps and 3 for one that always works.
