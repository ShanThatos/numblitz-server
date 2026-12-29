// Contests, with made-up tricks and a store in memory.

import { deepStrictEqual as same, ok, throws } from "node:assert/strict";
import {
  buildTest,
  DRAWN_GAP,
  isNumberSense,
  KIND_GAP,
  MATH_LENGTH,
  MATH_TRICK_GAP,
  MATH,
  MOST_DRAWN,
  MOST_USES,
  NUMBER_SENSE,
  PART_GAP,
  planTest,
  type Question,
  RECENT_TESTS,
  TEST_LENGTH,
  type TestKind,
  TRICK_GAP,
  type Version,
  withoutChoices,
  withoutNumbers,
} from "../functions/contest/build.ts";
import { readTopics } from "../functions/contest/worksheet.ts";
import { withChoices } from "../functions/contest/choices.ts";
import { isGoodEstimate } from "../functions/contest/estimate.ts";
import { gradeTest, isCorrectAnswer, MATH_POINTS, NUMBER_SENSE_POINTS } from "../functions/contest/grade.ts";
import {
  buildClear,
  type Code,
  type CodeUse,
  type Contest,
  createHandler,
  type Entry,
  type CustomQuiz,
  KEPT_PRACTICES,
  type PracticeScore,
  MOST_PRINTS_A_DAY,
  MOST_QUIZZES_A_DAY,
  MOST_SAVED_QUIZZES,
  type News,
  type Print,
  type QuizEntry,
  type QuizSummary,
  type Store,
  type Student,
} from "../functions/contest/handler.ts";
import { createParentStore } from "./parent_store.ts";
import { learnFrom } from "../functions/contest/alike.ts";
import { createMailer, type Mail, OutOfMail, RefusedMail } from "../functions/contest/mail.ts";
import { publicName, readName } from "../functions/contest/names.ts";
import { solutionsFor, solvePlain } from "../functions/contest/plain.ts";
import { Generator, hasFigure } from "../functions/problems/generator.ts";
import { Num } from "../functions/problems/number.ts";
import type { Solution } from "../functions/problems/steps.ts";
import {
  MOST_TRICKS,
  type Quiz,
  readContest,
  readCustomQuiz,
  readQuiz,
  type Round,
  tricksToFix,
} from "../functions/contest/progress.ts";
import { secureRandomInt } from "../functions/problems/random.ts";

const maker = (name: string, code: string) => ({ name, code, format: "auto", units: "", rtl: false });

/** 45 tricks of 15 kinds. Each has an easy version for the first half and a hard one for the second. */
const VERSIONS: Version[] = Array.from({ length: 45 }, (_, i) =>
  ["easy", "hard"].map((version, isHard) => ({
    trick: `trick_${i}`,
    version,
    kind: `kind_${i % 15}`,
    from: isHard ? 35 : 1,
    to: isHard ? 80 : 45,
    makers: [
      maker(
        `part_${i}`,
        `@var x = rand(${isHard ? "100, 200" : "10, 60"})\n@question {x} + ${i}\n@answer {x + ${i}}`,
      ),
    ],
  }))
).flat();

/** The same for general math, whose tests are shorter. */
const MATH_VERSIONS = VERSIONS.map((x) =>
  x.version === "easy" ? { ...x, to: 28 } : { ...x, from: 22, to: MATH_LENGTH }
);

/** Questions with a drawing, which are asked much more often than the others. */
const DRAWN_VERSIONS = [...MATH_VERSIONS, ...MATH_VERSIONS.map((x, i): Version => ({
  ...x,
  trick: `drawn_${x.trick}`,
  kind: `drawn_${x.kind}`,
  chance: 100_000,
  makers: x.makers.map((y) => ({
    ...y,
    name: `drawn_${y.name}`,
    code: `@var x = rand(100, 900)
@textquestion How long is the whole line?
@drawing Line ${"AEIOU"[i % 5]}${String.fromCharCode(65 + i % 26)} has two parts, {x} cm and 5 cm long.
@draw line (0, 0), (x, 0), (x + 5, 0)
@draw each side [((0, 0), (x, 0), f"{x} cm"), ((x, 0), (x + 5, 0), "5 cm")]
@answer {x + 5}`,
  })),
}))];

/** The first way to work out a question. */
const stepsFor = (...x: Parameters<typeof solutionsFor>) => solutionsFor(...x)?.[0].steps;

Deno.test("puts each question where it belongs, away from others like it", () => {
  const taken = new Set([1, 2, 10, 20, 30, 40, 50, 60, 70, 80]);
  for (let run = 0; run < 50; run++) {
    const plan = planTest(VERSIONS, taken)!;
    same(plan.length, TEST_LENGTH);
    plan.forEach((version, i) => {
      same(version === null, taken.has(i + 1));
      if (!version) return;
      ok(version.from <= i + 1 && i + 1 <= version.to);
      const before = plan.slice(0, i).filter((x) => x?.trick === version.trick);
      ok(before.length < 2);
      ok(before.every((x) => x!.version === "easy" && version.version === "hard"));
      const near = (gap: number) => plan.slice(Math.max(0, i - gap), i);
      ok(near(TRICK_GAP).every((x) => x?.trick !== version.trick), "the trick came back too soon");
      ok(near(KIND_GAP).every((x) => x?.kind !== version.kind), "the kind came back too soon");
    });
  }
  same(planTest(VERSIONS.slice(0, 2), taken), null);
  throws(() => buildTest(VERSIONS.slice(0, 2), "middle"), /no plan/);
});

Deno.test("asks more often what real tests ask more often", () => {
  // Three times as many tricks, so that a test has a choice. A third has the higher chance.
  const versions = [1, 20, 20].flatMap((less, copy) =>
    VERSIONS.map((x) => ({ ...x, trick: `${x.trick}_${copy}`, chance: 100 / less }))
  );
  let [often, seldom] = [0, 0];
  for (let run = 0; run < 30; run++) {
    for (const version of planTest(versions, new Set())!) {
      if (version!.chance === 100) often++;
      else seldom++;
    }
  }
  ok(often > seldom * 2, `${often} and ${seldom}`);
});

Deno.test("asks a wide trick up to four times, each time harder", () => {
  const wide = [1, 2, 3, 4, 5].map((step): Version => ({
    ...VERSIONS[0],
    trick: "wide",
    version: `${step}`,
    kind: "wide",
    from: step * 12 - 11,
    to: 80,
    chance: 3000,
    makers: [maker(`wide_${step}`, "")],
  }));
  let most = 0;
  for (let run = 0; run < 50; run++) {
    const plan = planTest([...VERSIONS, ...wide], new Set())!;
    const places = plan.flatMap((x, i) => x?.trick === "wide" ? [i] : []);
    ok(places.every((x, i) => i === 0 || x - places[i - 1] > TRICK_GAP), "the trick came back too soon");
    const steps = places.map((x) => plan[x]!.from);
    same(steps, [...new Set(steps)].sort((a, b) => a - b));
    most = Math.max(most, places.length);
  }
  same(most, MOST_USES);
});

Deno.test("asks one part of a trick at most twice in number sense, and once in general math", () => {
  // Harder and harder, but always with the same words.
  const onePart = [1, 2, 3, 4].map((step): Version => ({
    ...VERSIONS[0],
    trick: "one_part",
    version: `${step}`,
    kind: "one_part",
    from: step * 10,
    to: 80,
    chance: 3000,
    makers: [maker("one_part", "")],
  }));
  const more = VERSIONS.map((x) => ({ ...x, trick: `more_${x.trick}`, makers: [maker(`more_${x.makers[0].name}`, "")] }));
  for (const [shape, limit] of [[NUMBER_SENSE, 2], [MATH, 1]] as const) {
    let most = 0;
    for (let run = 0; run < 50; run++) {
      const plan = planTest([...VERSIONS, ...more, ...onePart], new Set(), [], secureRandomInt, shape)!;
      const places = plan.flatMap((x, i) => x?.trick === "one_part" ? [i] : []);
      ok(places.every((x, i) => i === 0 || x - places[i - 1] > PART_GAP), "the part came back too soon");
      most = Math.max(most, places.length);
    }
    same(most, limit);
  }
});

Deno.test("asks only a few questions about a narrow idea", () => {
  // Half of the tricks are about bases, and asked more often than the others.
  const bases = VERSIONS.map((x) => ({ ...x, trick: `bases_${x.trick}`, kind: "bases", chance: 3000 }));
  const versions = [...VERSIONS, ...bases].map((x, i) => ({ ...x, makers: [maker(`${i}`, "")] }));
  for (const shape of [NUMBER_SENSE, MATH]) {
    for (let run = 0; run < 30; run++) {
      const plan = planTest(versions, new Set(), [], secureRandomInt, shape)!;
      same(plan.filter((x) => x!.kind === "bases").length, shape.mostNarrow);
    }
  }
});

Deno.test("never asks one sentence twice in a test, with other numbers", () => {
  const count = (i: number) => maker(`count_${i}`, "@var n = rand(20, 9000)\n@textquestion How many digits are in ${n}$?\n@answer {n}");
  const versions = [
    ...VERSIONS,
    ...[1, 2, 3, 4, 5].map((i): Version => ({
      ...VERSIONS[0],
      trick: `count_${i}`,
      kind: `count_${i}`,
      to: 80,
      chance: 3000,
      makers: [count(i)],
    })),
  ];
  const counts = Array.from({ length: 20 }, () =>
    buildTest(versions, "middle").filter(({ question }) => question.startsWith("How many digits")).length
  );
  same(Math.max(...counts), 1);
});

Deno.test("asks the same in a student's first test as in the later ones", () => {
  // Three times as many tricks, so that a test has a choice. A third is asked more often.
  const versions = [20, 1, 1].flatMap((chance, copy) =>
    VERSIONS.map((x) => ({
      ...x,
      trick: `${copy ? "seldom" : "often"}_${copy}_${x.trick}`,
      chance,
      makers: x.makers.map(({ code, name }) => maker(`${name}_${copy}`, code.replace("{x} +", `{x} + ${copy}000 +`))),
    }))
  );
  const [first, later] = [0, RECENT_TESTS].map((before) => {
    let seldom = 0;
    for (let run = 0; run < 20; run++) {
      const tests: Question[][] = [];
      for (let i = 0; i <= before; i++) tests.unshift(buildTest(versions, "middle", tests));
      seldom += tests[0].filter(({ name }) => name.startsWith("seldom")).length / 20;
    }
    return seldom;
  });
  ok(Math.abs(first - later) < later / 4, `${first} and ${later}`);
});

Deno.test("never asks the same question twice, however it is written", () => {
  // Every trick asks for one of 100 products, in either order, so most of them clash.
  const code = (i: number) =>
    `@var x = rand(10, 20)\n@var y = rand(30, 40)\n@question {x} \\times {y}\n@question {y} \\times {x}\n` +
    `@answer {x * y}\n@key ["key ${i}", x, y]`;
  const versions = VERSIONS.map((x, i) => ({ ...x, makers: [maker(`part_${i}`, code(i))] }));
  for (let run = 0; run < 10; run++) {
    const questions = buildTest(versions, "middle");
    same(questions.length, TEST_LENGTH);
    // Two estimates, such as 2 days in minutes and a circle with a radius of 2, can share their numbers.
    const written = questions.filter(({ name }) => name.startsWith("trick"))
      .map(({ question }) => question.match(/\d+/g)!.sort().join(" "));
    same(new Set(written).size, written.length);
    questions.forEach(({ answer }, i) => ok(i === 0 || answer !== questions[i - 1].answer));
  }
  // A square is a product too.
  const squares = (i: number) => maker(`squares_${i}`, "@var x = rand(10, 90)\n@question {x}^2\n@question {x} \\times {x}\n@answer {x * x}");
  for (let run = 0; run < 10; run++) {
    const answers = buildTest(VERSIONS.map((x, i) => ({ ...x, makers: [squares(i)] })), "middle")
      .filter(({ exact, name }) => exact === undefined && name !== "warmup")
      .map(({ answer }) => answer);
    same(new Set(answers).size, answers.length);
  }
  // Dividing by a fraction is multiplying with it upside down.
  const divide = { ...VERSIONS[0], trick: "divide", to: 80, chance: 3000, makers: [
    maker("divide", "@question \\frac{{2}}{{5}} \\div \\frac{{10}}{{7}}\n@answer \\frac{{7}}{{25}}"),
  ] };
  const asksIt = (secret: Question[]) =>
    buildTest([divide, ...VERSIONS], "middle", [], secret).some(({ name }) => name === "divide");
  ok(Array.from({ length: 10 }, () => asksIt([])).some(Boolean));
  const product = { ...question("$\\frac{7}{25}$"), question: "$\\frac{7}{10} \\times \\frac{2}{5}$" };
  ok(Array.from({ length: 10 }, () => asksIt([product])).every((x) => !x));
  const oneProblem = (i: number) => maker(`one_${i}`, "@question 2 + 2\n@answer 4");
  throws(
    () => buildTest(VERSIONS.map((x, i) => ({ ...x, makers: [oneProblem(i)] })), "middle"),
    /too few problems/,
  );
});

Deno.test("gives plain schoolwork only its answer", () => {
  const warmup = (text: string) => ({ ...question("$1$"), name: "warmup", question: `$${text}$` });
  const shortcuts = ["36 \\times 25", "186 \\times 5", "735 \\div 15", "60 \\div 2.5", "57 + 98", "82 - 39"];
  const plain = ["57 + 62", "684 \\div 9", "36 \\times 7", "17 \\div 5", "\\frac{3}{4} \\times \\frac{8}{9}"];
  for (const text of shortcuts) {
    ok(solvePlain(warmup(text)), text);
    // On paper these are plain too.
    same(solvePlain(warmup(text), "general math"), null);
  }
  for (const text of plain) {
    same(solvePlain(warmup(text)), null);
    ok(solvePlain(warmup(text), "choices"), text);
  }
  const estimate = (text: string, exact: number) => ({ ...warmup(text), name: "estimate", exact });
  same(solvePlain(estimate("4332 + 1528 - 681", 5179)), null);
  ok(solvePlain(estimate("349^2", 349 ** 2)));

  // The ways of a trick can tell the tests apart. The wrong choices come from the first way.
  const codes = new Map([["sum", { parts: [maker("sum", [
    "@read plus(a, b)\n@answer {a + b}",
    "@way test == \"choices\"\n@step Hidden.\n@math ${a} + {b} = {a + b}$",
    "@way test == \"general math\"\n@step Add.\n@math ${a} + {b} = {a + b}$",
  ].join("\n"))] }]]);
  const sum = { ...question("$5$"), name: "sum", question: "$2 + 3$" };
  same(stepsFor(codes, sum), undefined);
  same(stepsFor(codes, { ...sum, written: "$5$" })?.[0].do, "Add.");
  same(stepsFor(codes, sum, "choices")?.[0].do, "Hidden.");
});

Deno.test("never makes a question multiple choice", () => {
  const made = { ...question("A"), format: "multiplechoice", any_form: true };
  const thirds = { ...made, question: "Which is larger, $\\frac{1}{4}$ or $\\frac{2}{3}$?", choices: ["$\\frac{1}{4}$", "$\\frac{2}{3}$"], answer: "B" };
  same(withoutChoices(thirds), {
    ...thirds,
    choices: null,
    answer: "$\\frac{2}{3}$",
    format: "fraction",
    units: "(fraction)",
    any_form: false,
  });
  // The question alone doesn't say what to choose from.
  same(withoutChoices({ ...made, question: "Which is prime?", choices: ["$9$", "$7$"], answer: "B" }), null);
  same(withoutChoices(question("$4$")), question("$4$"));

  // A whole test, from tricks that are multiple choice in quizzes.
  const compare = "@var a = rand(2, 90)\n@textquestion Which is larger, $\\frac{{{a}}}{{97}}$ or $\\frac{{{a + 1}}}{{97}}$?\n" +
    "@answer \\frac{{{a + 1}}}{{97}}\n@choices [f\"\\\\frac{{{x}}}{{97}}\" for x in [a, a + 1]]\n@numchoices 2";
  const pick = "@var a = rand(2, 90)\n@textquestion Which is {a}?\n@answer {a}\n@choices [a + 1, a + 2]\n@numchoices 2";
  const versions = [
    { ...VERSIONS[0], trick: "compare", kind: "compare", to: 80, makers: [compare, pick].map((code) => ({ ...maker("compare", code), format: "multiplechoice" })) },
    ...VERSIONS,
  ];
  let compared = 0;
  for (let run = 0; run < 20; run++) {
    for (const { name, choices, format, answer } of buildTest(versions, "middle")) {
      same(choices, null);
      ok(format !== "multiplechoice");
      if (name !== "compare") continue;
      compared++;
      ok(/^\$\\frac\{\d+\}\{97\}\$$/.test(answer), answer);
    }
  }
  ok(compared > 0, "the trick should suit the test");
});

Deno.test("gives every general math question five choices", () => {
  const steps = new Map(VERSIONS.map(({ trick }) => [trick, { parts: [maker(trick, STEPS)] }]));
  const recent: Question[][] = [];
  for (let run = 0; run < 20; run++) {
    const questions = buildTest(MATH_VERSIONS, "math", recent, [], secureRandomInt, steps);
    recent.unshift(questions);
    recent.splice(RECENT_TESTS);
    same(questions.length, MATH_LENGTH);
    questions.forEach((question, i) => {
      const { choices, answer, written, name, format } = question;
      same([choices!.length, new Set(choices).size, format], [5, 5, "multiplechoice"]);
      same(choices!["ABCDE".indexOf(answer)], written);
      ok(stepsFor(steps, question, "choices"), "a made choice hides the steps");
      same(!stepsFor(steps, question), name === "warmup");
      const near = questions.slice(Math.max(0, i - MATH_TRICK_GAP), i);
      ok(name === "warmup" || near.every((x) => x.name !== name), "the trick came back too soon");
      ok(i === 0 || written !== questions[i - 1].written, "two answers in a row are the same");
    });
  }
  // What was asked lately doesn't come back with other choices.
  const asked = recent.flat().map(({ question }) => question);
  same(new Set(asked).size, asked.length);
});

Deno.test("makes elementary general math tests of their own", () => {
  const steps = new Map(VERSIONS.map(({ trick }) => [trick, { parts: [maker(trick, STEPS)] }]));
  const warmupsOf = (kind: TestKind) =>
    buildTest(MATH_VERSIONS, kind, [], [], secureRandomInt, steps).flatMap(({ name, choices }, i) => {
      same(choices!.length, 5);
      return name === "warmup" ? [i + 1] : [];
    });
  same(warmupsOf("elementary_math"), [1, 2, 3, 4, 6, 13]);
  same(warmupsOf("math"), [1, 2, 3, 4, 6, 9]);
});

/** Only tests ask it. Its words can't be read, so it hands its numbers over. */
const APPLES = "@var a = rand(20, 900)\n@textquestion Ana has {a} apples and eats 3. How many are left?\n" +
  "@given a\n@answer {a - 3}\n@way\n@step Take 3 away.\n@math ${a} - 3 = {a - 3}$";

Deno.test("asks questions without a page, with their solutions", () => {
  const apples = maker("test_apples", APPLES);
  const version = {
    ...VERSIONS[0],
    trick: "test_apples",
    hasPage: false,
    kind: "apples",
    to: 80,
    chance: 3000,
    makers: [apples],
  };
  const methods = new Map([["test_apples", { parts: [apples] }]]);
  const isApples = ({ question }: Question) => question.startsWith("Ana");
  const recent: Question[][] = [];
  let asked = 0;
  for (let run = 0; run < 30; run++) {
    const test = buildTest([version, ...VERSIONS], "middle", recent);
    test.forEach((question, i) => {
      if (!isApples(question)) return;
      asked++;
      // This name has no page, so nobody gets a link.
      same([question.name, question.made!.by], ["warmup", "test_apples"]);
      const a = Number(/\d+/.exec(question.question)![0]);
      same(solutionsFor(methods, question), [{ steps: [{ do: "Take 3 away.", math: [`$${a} - 3 = ${a - 3}$`] }] }]);
      ok(recent.every((x) => !isApples(x[i])), "it came back to its place");
      ok(recent.flat().every((x) => x.question !== question.question), "it came back");
    });
    recent.unshift(test);
    recent.splice(RECENT_TESTS);
  }
  ok(asked > 10, `only ${asked}`);
});

Deno.test("solves a part that only tests ask in its own way, under the name of its trick", () => {
  const part = maker("taking_away_apples", APPLES);
  const version = {
    ...VERSIONS[0],
    trick: "taking_away",
    hasPage: true,
    kind: "apples",
    to: 80,
    chance: 3000,
    makers: [part],
  };
  // The trick doesn't know this part, and would work it out in another way.
  const trick = maker(
    "taking_away",
    "@var a = rand(20, 90)\n@question {a} - 3\n@read minus(a, 3)\n@answer {a - 3}\n@way\n@step No.",
  );
  const methods = new Map([
    ["taking_away", { title: "Taking away", parts: [trick] }],
    ["taking_away_apples", { parts: [part] }],
  ]);
  let asked: Question | undefined;
  while (!asked) asked = buildTest([version, ...VERSIONS], "middle").find(({ name }) => name === "taking_away");
  same(asked.made!.by, "taking_away_apples");
  const [solution] = solutionsFor(methods, asked)!;
  same([solution.name, solution.steps[0].do], ["Taking away", "Take 3 away."]);
});

Deno.test("makes wrong choices that look like the answer", () => {
  const ask = (question: string, answer: string, more: Partial<Question> = {}) =>
    Array.from({ length: 50 }, () => {
      const problem = {
        name: "x",
        question,
        choices: null,
        answer,
        format: "number",
        units: "",
        rtl: false,
        any_form: true,
        ...more,
      };
      const made = withChoices(problem, null, secureRandomInt)!;
      same(new Set(made.choices).size, 5);
      same([made.format, made.any_form], ["multiplechoice", false]);
      return { ...made, right: made.choices!["ABCDE".indexOf(made.answer)] };
    });
  const every = (made: ReturnType<typeof ask>, pattern: RegExp) =>
    made.forEach(({ choices }) => choices!.forEach((x) => ok(pattern.test(x), x)));

  const hours = ask("How many hours is that?", "$3$", { units: "hours" });
  every(hours, /^\$([2-9]|[1-3]\d)\$ hours$/);
  same(hours[0].right, "$3$ hours");
  every(ask("$\\frac{1}{2} + \\frac{1}{3}$", "$\\frac{5}{6}$"), /^\$\\frac\{\d+\}\{\d+\}\$$/);
  every(ask("How much?", "$2\\frac{1}{3}$"), /^\$\d+\\frac\{\d+\}\{\d+\}\$$/);
  every(ask("How much is it?", "$12.50$", { format: "money" }), /^\\\$\$\d*\.\d\d\$$/);
  every(ask("$1.2 + 3.4$", "$4.6$"), /^\$(\d+|\d*\.\d+)\$$/);
  every(ask("$20$", "$24$", { units: "(base 8)" }), /^\$[0-7]+\$ \(base 8\)$/);
  every(ask("What is the remainder of $75 \\div 9$?", "$3$"), /^\$[0-8]\$$/);
  every(ask("What is the probability of heads?", "$\\frac{1}{4}$"), /frac/);
  // Where the answer can be below zero, its opposite is always there.
  // A word that isn't about the answer sets no limit.
  const numbers = (made: ReturnType<typeof ask>[number]) => made.choices!.map((x) => Number(x.slice(1, -1)));
  ok(ask("How many 3-digit numbers have the digit $7$ in them?", "$252$").every((x) => numbers(x).every((n) => n > 9)));
  every(ask("What is the last digit of $3^{50}$?", "$9$"), /^\$\d\$$/);
  every(ask("The number $5\\,n$ is even. What is the smallest digit $n$?", "$0$"), /^\$\d\$$/);
  every(ask("The probability of rain is $\\frac{2}{9}$. What are the odds against rain?", "$\\frac{7}{2}$"), /frac/);
  // Small answers have enough choices too.
  every(ask("How many hours is that?", "$2$", { units: "hours" }), /^\$([2-9]|10)\$ hours$/);
  every(ask("What is the probability of heads?", "$\\frac{1}{2}$"), /frac\{[1-4]\}/);
  every(ask("How much?", "$4\\frac{1}{2}$"), /^\$\d\\frac/);
  // The GCF divides one of the numbers, and the LCM is a multiple of one.
  ok(ask("What is the GCF of $12$ and $30$?", "$6$").every((x) => numbers(x).every((n) => n > 0 && n <= 12)));
  ok(ask("What is the LCM of $12$ and $18$?", "$36$").every((x) => numbers(x).every((n) => n > 17 && n % 6 === 0)));
  // Among round numbers, 3199 would stand out.
  every(ask("$200 \\times 16$", "$3200$"), /0\$$/);
  const signed = ask("If $3x - 4 = -19$, what is $x$?", "$-5$");
  // The opposite comes often, but not always, or the answer would always be one of two opposites.
  const opposites = signed.filter(({ choices }) => choices!.includes("$5$")).length;
  ok(opposites > 5 && opposites < 45, `${opposites} of 50 have the opposite`);
  // The sign alone tells nothing, and neither does which number comes with its opposite.
  const pairs = signed.filter((x) => numbers(x).some((n) => n > 0 && n !== 5 && numbers(x).includes(-n)));
  ok(pairs.length > 10, `only ${pairs.length} of 50 have another pair`);
  every(ask("What is the positive root of $x^2 - 4x - 96 = 0$?", "$12$"), /^\$\d+\$$/);
  // Beside 30 edges, nobody would believe 3 or 300.
  every(ask("How many edges does a regular icosahedron have?", "$30$"), /^\$[1-6]\d\$$/);
  every(ask("How many are left?", "$5$"), /^\$\d+\$$/);
  // A number of any place can be right, not mostly the one in the middle.
  const places = new Set(ask("How many are there?", "$52$").map(({ choices }) =>
    choices!.map((x) => Number(x.slice(1, -1))).filter((x) => x < 52).length
  ));
  ok(places.size >= 4);
  // Numbers from halfway through the work are among them.
  const work = [{ do: "Add.", math: ["$20 + 17 = 37$"] }, { do: "Double it.", math: ["$37 \\times 2 = 74$"] }];
  const problem = { name: "x", question: "$(20 + 17) \\times 2$", choices: null, answer: "$74$", format: "number", units: "", rtl: false, any_form: false };
  const made = Array.from({ length: 50 }, () => withChoices(problem, work, secureRandomInt)!.choices!);
  ok(made.filter((choices) => choices.includes("$37$")).length > 12);
  // It keeps a problem's own choices, but only if there are five.
  const own = { ...problem, answer: "B", choices: ["a", "b", "c", "d", "e"], format: "multiplechoice" };
  same(withChoices(own, null, secureRandomInt), own);
  same(withChoices({ ...own, choices: ["a", "b"] }, null, secureRandomInt), null);
  same(withChoices({ ...problem, answer: "$x + 1$" }, null, secureRandomInt), null);
});

Deno.test("doesn't give the answer away by how close the choices are to each other", () => {
  // Picks the choice that most others look made from: 1, 2, 5, 10, 20 away, or twice as large.
  const guess = (values: number[]) => {
    const near = values.map((x) =>
      values.filter((y) => x !== y && (/^[125]0*$/.test(`${Math.abs(x - y)}`) || x === 2 * y || y === 2 * x)).length
    );
    const best = values.filter((_, i) => near[i] === Math.max(...near));
    return best[secureRandomInt(best.length)];
  };
  let right = 0;
  for (let i = 0; i < 1000; i++) {
    const answer = 40 + secureRandomInt(300);
    const problem = { name: "x", question: "How many are left?", choices: null, answer: `$${answer}$`, format: "number", units: "", rtl: false, any_form: false };
    if (guess(withChoices(problem, null, secureRandomInt)!.choices!.map((x) => +x.slice(1, -1))) === answer) right++;
  }
  // Blind guesses are right 200 times.
  ok(right < 330, `${right} of 1000 guesses are right`);
});

Deno.test("leaves out choices that a glance at the question rules out", () => {
  const ask = (question: string, answer: string, math: string[] = [], likely: number[] = [], units = "") => {
    const format = answer.includes("frac") ? "mixed" : answer.includes(".") ? "decimal" : "number";
    const problem = { name: "x", question, choices: null, answer: `$${answer}$`, format, units, rtl: false, any_form: false };
    return Array.from({ length: 60 }, () => {
      const steps = math.length ? [{ do: "Work.", math }] : null;
      const { choices } = withChoices(problem, steps, secureRandomInt, [likely.map((n) => new Num(n))])!;
      same(new Set(choices).size, 5);
      return choices!.map((x) => x.split("$")[1]);
    });
  };
  const every = (made: string[][], isFine: (n: number) => boolean) =>
    made.forEach((choices) => ok(choices.every((x) => isFine(+x)), `${choices}`));
  const isEven = (n: number) => n % 2 === 0;

  // One even factor makes a product even.
  every(ask("$28 \\times 43$", "1204"), isEven);
  every(ask("$27 \\times 43$", "1161"), (n) => !isEven(n) && n % 5 > 0);
  every(ask("$35 \\times 17$", "595"), (n) => n % 10 === 5);
  // The same in words, also for the mistakes that a trick names.
  every(ask("A car goes $24$ miles with a gallon. How far does it go with $13$?", "312", ["$24 \\times 13 = 312$"], [311, 37]), isEven);
  // After more work one such mistake may stay, because many people make it.
  const term = ["$9 - 1 = 8$", "$8 \\times 4 = 32$", "$62 - 32 = 30$"];
  ask("What is the 9th term of $62, 58, 54, \\dots$?", "30", term, [31, 29, 27, 33]).forEach((choices) =>
    same(choices.filter((x) => !isEven(+x)).length, 1)
  );
  // Nobody can see whether 72 ÷ 8 is even, but 63 ÷ 9 has to be odd.
  ok(ask("How many rows of $8$ are $72$ chairs?", "9", ["$72 \\div 8 = 9$"]).flat().some((x) => isEven(+x)));
  every(ask("How many rows of $9$ are $63$ chairs?", "7", ["$63 \\div 9 = 7$"]), (n) => !isEven(n));

  every(ask("What is the largest odd number less than $3,159$?", "3157", [], [3158, 3156]), (n) => !isEven(n) && n < 3159);
  every(ask("What is the remainder of $20,115 \\div 12$?", "3"), (n) => !isEven(n) && n < 12);
  every(ask("What is the square root of $5041$?", "71", [], [70, 72, 79]), (n) => !isEven(n));
  every(ask("What is the largest prime factor of $110$?", "11", [], [10, 22, 110]), (n) => !isEven(n));
  every(ask("The 4-digit number $3\\,8\\,4\\,n$ is divisible by $6$. Which digit is $n$?", "6"), isEven);

  // A quarter of a whole number ends in .25 or .75.
  every(ask("A square has an area of $169$ sq ft. How much is a quarter of it?", "42.25"), (n) => Number.isInteger(n * 4));
  // 350% is 3 and a part.
  ask("$350\\%$", "3\\frac{1}{2}").forEach((choices) => ok(choices.every((x) => x.startsWith("3\\frac")), `${choices}`));
  // In another base the last digit is the easy one.
  ask("$47_8 + 55_8 + 46_8$", "172", [], [], "(base 8)").forEach((choices) => ok(choices.every((x) => x.endsWith("2")), `${choices}`));
});

Deno.test("learns from other problems of the same kind which choices look possible", () => {
  const written = (question: string, answer: number) =>
    ({ name: "x", question, choices: null, answer: `$${answer}$`, format: "number", units: "", rtl: false, any_form: false });
  /** The choices of the first problem, made with the others at hand. */
  const ask = (makeOne: (i: number) => [question: string, answer: number], likely: number[] = []) => {
    const [first, ...others] = Array.from({ length: 41 }, (_, i) => written(...makeOne(i)));
    return Array.from({ length: 60 }, () => {
      const { choices } = withChoices(first, null, secureRandomInt, [likely.map((n) => new Num(n))], others)!;
      same(new Set(choices).size, 5);
      return choices!.map((x) => +x.split("$")[1]);
    });
  };
  const isSquare = (n: number) => Number.isInteger(Math.sqrt(n));

  // All areas are squares. The radius itself is a likely mistake, and no square.
  const area = (i: number): [string, number] =>
    [`A round pond is $${2 * (i + 13)}$π m around. Its area is $k$π sq m. What is $k$?`, (i + 13) ** 2];
  ask(area).forEach((choices) => ok(choices.every(isSquare), `${choices}`));
  ask(area, [13]).forEach((choices) => ok(choices.includes(13) && choices.filter(isSquare).length === 4, `${choices}`));

  // What is left is less than there was, and a mean is between the others.
  ask((i) => [`Of $${40 + i}$ ducks, $${3 + i % 7}$ fly away. How many stay?`, 37 + i - i % 7]).forEach((choices) =>
    ok(choices.every((n) => n < 40), `${choices}`)
  );
  ask((i) => [`Some geese weigh $${20 + i}$ and some $${44 + 3 * i}$ pounds. What is their mean?`, 32 + 2 * i]).forEach((choices) =>
    ok(choices.every((n) => n > 20 && n < 44), `${choices}`)
  );

  // A few problems, or others that ask something else, teach nothing.
  const [first, ...few] = Array.from({ length: 9 }, (_, i) => written(...area(i)));
  const other = Array.from({ length: 40 }, (_, i) => written(`How many legs do $${i}$ ducks have?`, 2 * i));
  same(learnFrom(first, 169, [...few, ...other]), null);
});

Deno.test("takes the wrong choices that a trick names first", () => {
  const ducks = maker(
    "ducks",
    "@var a = rand(3, 7)\n@textquestion $10$ ducks and geese. How many are ducks?\n@given a\n@answer {a}\n" +
      "@way\n@step Count.\n@wrong [10 - a, a]\n@wrong [x for x in range(1, 10) if x != 2]",
  );
  const generator = new Generator(ducks);
  const seen = new Set<string>();
  for (let i = 0; i < 100; i++) {
    const { problem, wrong } = generator.generate();
    const { choices } = withChoices(problem, null, secureRandomInt, wrong)!;
    const other = `$${10 - Number(problem.answer.slice(1, -1))}$`;
    ok(choices!.includes(other), "the first list comes first");
    same(new Set(choices).size, 5);
    ok(!choices!.includes("$2$") && choices!.every((x) => /^\$\d\$$/.test(x)), `${choices}`);
    choices!.forEach((x) => seen.add(x));
  }
  same(seen.size, 8);
  // Too few are filled up with small slips. A decimal can stand beside whole numbers if the trick says so.
  const few = { ...ducks, code: ducks.code.replace(/@wrong[^]*/, "@wrong [a + 1 / 2]") };
  const { problem, wrong } = new Generator(few).generate();
  const mixed = withChoices(problem, null, secureRandomInt, wrong)!.choices!;
  same(mixed.filter((x) => /^\$\d\.5\$$/.test(x)).length, 1);
  ok(mixed.every((x) => /^\$\d+(\.5)?\$$/.test(x)), `${mixed}`);
  // Only general math has choices, so a test in number sense never shows them.
  same(problem.choices, null);
});

Deno.test("puts the answer in every place among the choices that a trick names", () => {
  const long = [...Array(12).keys()].flatMap((i) => [-7 * (i + 1), 7 * (i + 1)]);
  const eggs = maker(
    "eggs",
    "@var a = rand(200, 300)\n@textquestion A farm has ${a}$ hens. Each lays one egg. How many eggs are there?\n@given a\n@answer {a}\n" +
      `@way\n@step Count.\n@wrong [a + i for i in [${long}]]`,
  );
  const generator = new Generator(eggs);
  const places = [0, 0, 0, 0, 0];
  for (let i = 0; i < 500; i++) {
    const { problem, wrong } = generator.generate();
    const { choices, answer } = withChoices(problem, null, secureRandomInt, wrong)!;
    const numbers = choices!.map((x) => Number(x.slice(1, -1)));
    const right = numbers["ABCDE".indexOf(answer)];
    places[numbers.filter((x) => x < right).length]++;
  }
  // 100 each on average.
  ok(places.every((x) => x > 50), `${places}`);
});

Deno.test("doesn't put the answer beside all choices that a trick names", () => {
  const hens = maker(
    "hens",
    "@var a = rand(200, 300)\n@textquestion A farm has ${a}$ hens. Each lays one egg. How many eggs are there?\n@given a\n@answer {a}\n" +
      "@way\n@step Count.\n@wrong [a + i for i in [-20, -10, -5, -2, -1, 1, 2, 5, 10, 20]]",
  );
  const generator = new Generator(hens);
  const isNear = (x: number, y: number) => [1, 2, 5, 10, 20].includes(Math.abs(x - y));
  let given = 0;
  for (let i = 0; i < 400; i++) {
    const { problem, wrong } = generator.generate();
    const { choices, answer } = withChoices(problem, null, secureRandomInt, wrong)!;
    const numbers = choices!.map((x) => Number(x.slice(1, -1)));
    const near = numbers.map((x) => numbers.filter((y) => isNear(x, y)).length);
    if (near.every((x, j) => x < near["ABCDE".indexOf(answer)] || "ABCDE"[j] === answer)) given++;
  }
  ok(given < 250, `${given} of 400 answers are the one that most others are close to`);
});

Deno.test("makes each test different from the latest ones", () => {
  const tests: Question[][] = [];
  let shared = 0;
  for (let run = 0; run < 30; run++) {
    const recent = tests.slice(0, RECENT_TESTS);
    const test = buildTest(VERSIONS, "middle", recent);
    const asked = new Set(recent.flat().map(({ question }) => question));
    test.forEach(({ name, question }, i) => {
      ok(!asked.has(question), `${question} came back`);
      if (name.startsWith("trick")) {
        ok(recent.every((x) => x[i].name !== name), `${name} came back to its place`);
      }
    });
    const tricks = new Set(test.map(({ name }) => name));
    const last = new Set(recent[0]?.map(({ name }) => name));
    shared += [...tricks].filter((x) => last.has(x)).length / tricks.size;
    tests.unshift(test);
  }
  ok(shared / tests.length < 0.9, "each test has the tricks of the last one");
});

Deno.test("never asks what is secret, even when that uses up a version", () => {
  const code = (i: number) => `@var x = rand(1, 5)\n@question {x} + ${1000 * i}\n@answer {x + ${1000 * i}}`;
  const small = { ...VERSIONS[0], trick: "small", makers: [maker("small", code(9))] };
  const secret = [1, 2, 3, 4, 5].map((x) => ({ name: "small", question: `$${x} + 9000$`, choices: null }));
  const versions = [small, ...VERSIONS];
  const usesSmall = (test: Question[]) => test.some(({ name }) => name === "small");
  let used = false;
  for (let run = 0; run < 20; run++) {
    used ||= usesSmall(buildTest(versions, "middle"));
    ok(!usesSmall(buildTest(versions, "middle", [], secret)));
  }
  ok(used, "the version should suit the test");
});

Deno.test("accepts whole numbers within 5% as estimates", () => {
  for (const [given, exact, expected] of [
    [950, 1000, true],
    [1050, 1000, true],
    [949, 1000, false],
    [1051, 1000, false],
    [1000.5, 1000, false],
    [-1000, 1000, false],
  ] as const) same(isGoodEstimate(given, exact), expected, `${given}`);
});

const question = (answer: string, exact?: number): Question => ({
  name: "a",
  question: "?",
  choices: null,
  answer,
  format: "number",
  units: "",
  rtl: false,
  any_form: false,
  ...(exact !== undefined && { exact }),
});

Deno.test("takes an answer only as the question asks for it", () => {
  for (const [given, answer, right] of [
    ["$.5$", "$.5$", true],
    ["$0.5$", "$.5$", false],
    ["$.50$", "$.5$", false],
    ["$8.00$", "$8.00$", true],
    ["$8$", "$8.00$", false],
    ["$8.0$", "$8.00$", false],
    ["$\\frac{1}{2}$", "$.5$", false],
    ["$\\frac{5}{2}$", "$2\\frac{1}{2}$", false],
    ["B", "B", true],
    ["$-7$", "$7$", false],
  ] as const) same(isCorrectAnswer(given, { answer, any_form: false }), right, given);
});

Deno.test("takes any form of an answer when the question doesn't ask for one", () => {
  const all = ["$2.5$", "$\\frac{5}{2}$", "$2\\frac{1}{2}$"];
  for (const answer of all) {
    for (const given of all) ok(isCorrectAnswer(given, { answer, any_form: true }), given);
    for (
      const given of [
        "$02.5$",
        "$2.50$",
        "$\\frac{10}{4}$",
        "$2\\frac{2}{4}$",
        "$1\\frac{3}{2}$",
        "$-2.5$",
        "$2$",
        "$2.$",
        "$2\\frac{1}{}$",
        "$2\\frac{1}{0}$",
        "$$",
      ]
    ) ok(!isCorrectAnswer(given, { answer, any_form: true }), given);
  }
  for (const [given, answer, right] of [
    ["$-.25$", "$-\\frac{1}{4}$", true],
    ["$-0.25$", "$-\\frac{1}{4}$", false],
    ["$-6\\frac{1}{4}$", "$-\\frac{25}{4}$", true],
    ["$.03125$", "$\\frac{1}{32}$", true],
    ["$.66666666666667$", "$\\frac{2}{3}$", false],
    ["$-3$", "$-3$", true],
    ["$-3.0$", "$-3$", false],
    ["$\\frac{3}{1}$", "$3$", false],
    ["$\\frac{6}{2}$", "$3$", false],
  ] as const) same(isCorrectAnswer(given, { answer, any_form: true }), right, given);
});

Deno.test("takes points off for misses, but not after the last answer", () => {
  const questions = Array.from({ length: 80 }, (_, i) => question(`$${i}$`));
  const answers = Array.from({ length: 46 }, (_, i) => (i < 3 ? "$$" : i < 5 ? "$99$" : `$${i}$`));
  const grade = gradeTest(questions, answers);
  same(
    [grade.score, grade.right, grade.missed, grade.reached],
    [185, 41, 5, 46],
  );
  same(grade.marks.slice(2, 6), ["skipped", "wrong", "wrong", "right"]);
  same(grade.marks[46], "not reached");
  same(gradeTest(questions, []).score, 0);
  same(gradeTest([question("$1000$", 1000)], ["$960$"]).score, 5);
  same(gradeTest([question("$1000$", 1000)], ["$900$"]).score, -4);
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const HOUR = 3_600_000;
const OPENS = Date.parse("2027-02-20T13:00:00Z");

const STEPS = "@read plus(a, b)\n@answer {a + b}\n@way\n@step Add {a} and {b}.\n@math ${a} + {b} = {a + b}$";

const WORKSHEET_CODE = "@var a = rand(11, 999)\n@question {a} - 3\n@read minus(a, 3)\n@answer {a - 3}";

const setUp = (changes: Partial<Contest> = {}, stepsFail = false) => {
  let time = OPENS;
  /** Who pays, when free access ends, and what a code gives. */
  const paying = new Set<string>();
  const free = new Map<string, string>();
  const access = { locksPrints: false, hasDrawings: false, use: "used" as CodeUse, given: "" };
  const contest: Contest = {
    id: id(1),
    title: "Practice contest",
    subject: "number_sense",
    level: "elementary",
    minutes: 10,
    opens_at: new Date(OPENS).toISOString(),
    closes_at: new Date(OPENS + 37 * HOUR).toISOString(),
    results_at: new Date(OPENS + 38 * HOUR).toISOString(),
    hidden: false,
    testers: [],
    members_only: false,
    ...changes,
  };
  const student = (n: number, account_id: string, name: string): Student => ({
    id: id(n),
    account_id,
    name,
    grade: 5,
    parent_email: `${account_id}@example.com`,
    token: id(n + 50),
    agreed_at: contest.opens_at,
    confirm_mail: "mail 0",
  });
  const students = [student(11, "ann", "Maya Patel"), student(12, "bob", "Leo")];
  const accounts = new Map([["ann@example.com", "ann"], ["bob@example.com", "bob"]]);
  /** Who uses each account, in a competition or not. */
  const names = new Map<string, Pick<Student, "name" | "grade">>();
  const codes: Code[] = [];
  const mails: Mail[] = [];
  /** How many emails went out today. */
  const mailbox = { today: 0, isFull: false, refuses: "" };
  /** The emails that are due, and when a parent stopped them. */
  const news: News[] = [];
  const prints: Print[] = [];
  let madePrints = 0;
  const customQuizzes: (CustomQuiz & { created_at: string })[] = [];
  const quizEntries: (QuizEntry & QuizSummary["entries"][number] & { quiz_id: string; student_id: string })[] = [];
  const tricks = new Map(
    [
      ...["times_5", "times_6"].map((name) => ({ name, code: WORKSHEET_CODE, format: "number", hidden: false })),
      { name: "secret_part", code: WORKSHEET_CODE, format: "number", hidden: true },
      { name: "estimating_sums", code: "", format: "estimate", hidden: false },
    ].map((trick) => [trick.name, { units: "", rtl: false, ...trick }]),
  );
  const printFiles: Record<string, string> = {};
  const stopped = new Map<string, string | null>([[id(90), null]]);
  const entries: Entry[] = [];
  const practiceScores: (PracticeScore & { student: string })[] = [];
  const others: Contest[] = [];
  const quizzes: Quiz[] = [];
  /** The kinds of tests that were made. */
  const kinds: TestKind[] = [];
  /** What another device does just before each save. */
  const meanwhile: ((entry: Entry) => void)[] = [];
  let made: Question[] | null = null;
  let added = 0;
  const find = <T extends { id: string }>(list: T[], id: string) =>
    Promise.resolve(structuredClone(list.find((x) => x.id === id) ?? null));
  const update = (id: string, values: Partial<Entry>) => {
    const entry = entries.find((x) => x.id === id && !x.finished_at);
    if (entry) Object.assign(entry, values);
    return Promise.resolve();
  };
  const parents = createParentStore(() => time);
  const store: Store = {
    ...parents.store,
    userId: (request) => Promise.resolve(request.headers.get("Authorization")),
    contest: (id) => find([contest, ...others], id),
    contests: () => Promise.resolve([contest, ...others]),
    studentOf: (user) =>
      Promise.resolve(structuredClone(students.find((x) => x.account_id === user) ?? null)),
    studentWith: (token) =>
      Promise.resolve(structuredClone(students.find((x) => x.token === token) ?? null)),
    addStudent: (values) => {
      if (students.some((x) => x.account_id === values.account_id)) return Promise.resolve(null);
      const added = { ...values, confirm_mail: null, id: id(20 + students.length) };
      students.push(added);
      return Promise.resolve(added);
    },
    saveStudent: (user, { name, grade }) => {
      names.set(user, { name, grade });
      Object.assign(students.find((x) => x.account_id === user) ?? {}, { name, grade });
      return Promise.resolve();
    },
    childEmail: (parentEmail) => {
      const children = students.filter((x) => x.parent_email === parentEmail);
      const [email] = [...accounts].find(([, account]) => account === children[0]?.account_id) ?? [];
      return Promise.resolve(children.length === 1 && email ? email : null);
    },
    forget: ({ account_id, parent_email }) => {
      students.splice(students.findIndex((x) => x.account_id === account_id), 1);
      if (accounts.get(parent_email) === account_id) accounts.delete(parent_email);
      return Promise.resolve();
    },
    accountWith: (email) => Promise.resolve(accounts.get(email) ?? null),
    signIn: (email) => {
      const account = accounts.get(email) ?? email.split("@")[0];
      accounts.set(email, account);
      return Promise.resolve({ account, token: `sign in ${account}` });
    },
    addCode: (code) => Promise.resolve(void codes.unshift({ ...code, tries: 0 })),
    code: (id) => find(codes, id),
    codesFor: (email) => Promise.resolve(codes.filter((x) => x.email === email)),
    countTry: ({ id }) => {
      codes.find((x) => x.id === id)!.tries++;
      return Promise.resolve(true);
    },
    forgetCode: (id) => Promise.resolve(void codes.splice(codes.findIndex((x) => x.id === id), 1)),
    unconfirmed: (before, count) =>
      Promise.resolve(
        structuredClone(students.filter((x) => !x.confirm_mail && x.agreed_at < before).slice(0, count)),
      ),
    forgetCodes: (before) => {
      const kept = codes.filter((x) => x.sent_at >= before);
      return Promise.resolve(void codes.splice(0, codes.length, ...kept));
    },
    claimNews: () => Promise.resolve(news.shift() ?? null),
    unclaimNews: (one) => Promise.resolve(void news.unshift(one)),
    setNews: (token, at) => Promise.resolve(stopped.has(token) && !!stopped.set(token, at)),
    entriesOf: (id) => Promise.resolve(entries.filter((x) => x.student_id === id)),
    student: (id) => find(students, id),
    entry: (id) => find(entries, id),
    entryOf: (contest, student) =>
      Promise.resolve(
        structuredClone(
          entries.find((x) => x.contest_id === contest && x.student_id === student) ?? null,
        ),
      ),
    membership: (user) =>
      Promise.resolve({
        free_until: free.get(user) ?? null,
        paid_until: paying.has(user) ? contest.results_at : null,
        is_on: true,
        is_live: true,
        is_owner: false,
        prints_locked: access.locksPrints,
      }),
    useAccessCode: (user, code) => {
      access.given = code;
      if (access.use === "used") free.set(user, contest.results_at);
      return Promise.resolve(access.use);
    },
    changeStudent: (id, values) =>
      Promise.resolve(void Object.assign(students.find((x) => x.id === id)!, values)),
    recentTests: () => Promise.resolve([]),
    unmade: () => Promise.resolve(made ? null : contest),
    versions: (kind) => {
      kinds.push(kind);
      return Promise.resolve(isNumberSense(kind) ? VERSIONS : access.hasDrawings ? DRAWN_VERSIONS : MATH_VERSIONS);
    },
    saveQuestions: (_, questions) => Promise.resolve(void (made ??= questions)),
    questions: () => Promise.resolve(structuredClone(made)),
    addEntry: (entry) => {
      const clashes = (x: Entry) =>
        x.student_id === entry.student_id && x.contest_id === entry.contest_id &&
        (x.contest_id !== null || !x.finished_at && x.subject === entry.subject);
      if (entries.some(clashes)) return Promise.resolve(null);
      const row: Entry = {
        ...entry,
        id: id(100 + added++),
        answers: [],
        seconds: [],
        started_at: new Date(time).toISOString(),
        finished_at: null,
        score: null,
        correct: null,
        missed: null,
      };
      entries.push(row);
      return Promise.resolve(structuredClone(row));
    },
    practicesOf: (student, subject) =>
      Promise.resolve(
        structuredClone(
          entries.filter((x) => x.student_id === student && !x.contest_id && x.subject === subject)
            .reverse(),
        ),
      ),
    forgetPractices: (ids) => {
      const kept = entries.filter((x) => !ids.includes(x.id));
      // As the database function does.
      for (const { id, student_id: student, subject, started_at, score, answers } of entries) {
        if (ids.includes(id) && answers.some((answer) => answer !== ""))
          practiceScores.push({ student, subject, taken_at: started_at, score: score! });
      }
      return Promise.resolve(void entries.splice(0, entries.length, ...kept));
    },
    practiceScores: (id) =>
      Promise.resolve(
        practiceScores.filter((x) => x.student === id).map(({ student: _, ...score }) => score),
      ),
    secretQuestions: (now) =>
      Promise.resolve(made && now < contest.results_at ? structuredClone(made) : []),
    saveAnswers: async (id, before, work) => {
      const entry = entries.find((x) => x.id === id)!;
      meanwhile.shift()?.(entry);
      if (entry.finished_at || JSON.stringify(entry.answers) !== JSON.stringify(before)) return false;
      await update(id, work);
      return true;
    },
    finish: (id, work, result) => update(id, { ...work, ...result }),
    unfinished: () => Promise.resolve(entries.filter((x) => !x.finished_at)),
    ranked: () =>
      Promise.resolve(
        entries.filter((x) => x.finished_at).map((x) => ({
          score: x.score!,
          missed: x.missed!,
          correct: x.correct!,
          grade: x.grade,
          student: students.find((s) => s.id === x.student_id)!,
        })),
      ),
    testsOf: (student) =>
      Promise.resolve(
        entries.filter((x) => x.student_id === student)
          .map((x) => ({ ...x, contest: x.contest_id ? contest : null })),
      ),
    quizzesOf: (user) => Promise.resolve(user === "ann" ? quizzes : []),
    methods: () =>
      stepsFail
        ? Promise.reject(new Error("the database is down"))
        : Promise.resolve(new Map(VERSIONS.map(({ trick }) => [trick, { parts: [maker(trick, STEPS)] }]))),
    trickNames: () =>
      Promise.resolve(["times_5", ...entries.flatMap((x) => x.questions.map(({ name }) => name))]),
    printsOf: (user) =>
      Promise.resolve(
        prints.filter((x) => x.account_id === user)
          .map(({ account_id: _, questions, ...print }) => ({ ...print, length: questions.length })),
      ),
    tricks: () => Promise.resolve(tricks),
    levelRows: (names) =>
      Promise.resolve(names.filter((name) => name === "times_5").map((name) => ({
        trick: name,
        parts: [name],
        rules: "@condition a < 100",
        elementary: [10, 20],
        elementary_math: null,
        elementary_quiz: null,
      }))),
    forgetPrint: (id) => {
      prints.splice(prints.findIndex((x) => x.id === id), 1);
      return Promise.resolve();
    },
    print: (id) => find(prints, id),
    recentPrints: (user, { subject, level }, count) =>
      Promise.resolve(
        prints.filter((x) => x.account_id === user && x.subject === subject && x.level === level).slice(0, count)
          .map(({ questions }) => questions),
      ),
    printedQuestions: (since) =>
      Promise.resolve(prints.filter((x) => x.created_at > since).flatMap(({ questions }) => questions)),
    printFile: (id, file) => Promise.resolve(printFiles[id + file] ?? null),
    addPrintFiles: (id, files) => {
      for (const [file, pdf] of Object.entries(files)) printFiles[id + file] ??= pdf;
      return Promise.resolve();
    },
    addPrint: (print) => {
      const row: Print = { ...print, id: id(500 + madePrints++), created_at: new Date(time).toISOString() };
      prints.unshift(row);
      return Promise.resolve(structuredClone(row));
    },
    addQuiz: (quiz) => {
      const row = { ...quiz, id: id(700 + customQuizzes.length), created_at: new Date(time).toISOString() };
      customQuizzes.unshift(row);
      return Promise.resolve(row);
    },
    quiz: (id) => find(customQuizzes, id),
    customQuizzesOf: (user) =>
      Promise.resolve(
        customQuizzes.filter((x) => x.account_id === user)
          .map((quiz) => ({ ...quiz, entries: quizEntries.filter((x) => x.quiz_id === quiz.id) })),
      ),
    forgetQuiz: (id) => {
      customQuizzes.splice(customQuizzes.findIndex((x) => x.id === id), 1);
      quizEntries.splice(0, quizEntries.length, ...quizEntries.filter((x) => x.quiz_id !== id));
      return Promise.resolve();
    },
    addQuizEntry: (entry) => {
      const row = {
        ...entry,
        id: id(800 + quizEntries.length),
        quiz: customQuizzes.find((x) => x.id === entry.quiz_id)!,
        answers: [],
        started_at: new Date(time).toISOString(),
        finished_at: null,
        correct: null,
        length: entry.questions.length,
      };
      quizEntries.unshift(row);
      return Promise.resolve(row);
    },
    quizEntry: (id) => find(quizEntries, id),
    openQuizEntry: (quiz, student) =>
      Promise.resolve(
        structuredClone(
          quizEntries.find((x) => x.quiz_id === quiz && x.student_id === student && !x.finished_at) ?? null,
        ),
      ),
    finishedQuizzes: (student, since) =>
      Promise.resolve(
        quizEntries.filter((x) => x.student_id === student && x.finished_at && x.finished_at > since),
      ),
    saveQuizAnswers: (id, before, answers) => {
      const entry = quizEntries.find((x) => x.id === id)!;
      const isOld = !!entry.finished_at || JSON.stringify(entry.answers) !== JSON.stringify(before);
      if (!isOld) entry.answers = answers;
      return Promise.resolve(!isOld);
    },
    finishQuiz: (id, result) => Promise.resolve(void Object.assign(quizEntries.find((x) => x.id === id)!, result)),
  };
  const handle = createHandler(
    store,
    {
      send: (mail) =>
        mailbox.isFull
          ? Promise.reject(new OutOfMail("daily_quota_exceeded"))
          : mail.to === mailbox.refuses
          ? Promise.reject(new RefusedMail("422"))
          : Promise.resolve({ id: `mail ${mails.push(mail)}`, today: ++mailbox.today }),
    },
    () => time,
  );
  const call = async (user: string | null, path: string, body?: unknown, app?: string) => {
    const response = await handle(
      new Request(`https://x.test/functions/v1/contest${path}`, {
        method: body ? "POST" : "GET",
        headers: { ...(user && { Authorization: user }), ...(app && { "X-NumBlitz-App": app }) },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  return {
    access,
    accounts,
    parents,
    call,
    codes,
    contest,
    quizEntries,
    entries,
    free,
    kinds,
    names,
    others,
    students,
    mails,
    mailbox,
    meanwhile,
    news,
    prints,
    stopped,
    quizzes,
    wait: (milliseconds: number) => time += milliseconds,
    join: () => ["ann", "bob"].forEach((user) => paying.add(user)),
    start: async (user: string) => {
      await call(null, "/make", {});
      return call(user, "/start", { contest: contest.id });
    },
  };
};

const rightAnswers = (entry: Entry, count: number) =>
  entry.questions.slice(0, count).map((x) => x.answer);

Deno.test("makes the questions of a contest only when asked for that", async () => {
  const { call, kinds } = setUp();
  // Families must never wait for it.
  same((await call("ann", "")).status, 200);
  same(kinds, []);
  same((await call(null, "/make", {})).body, { made: true });
  same(kinds.length, 1);
  same((await call(null, "/make", {})).body, { made: false });
  same(kinds.length, 1);
});

Deno.test("runs a contest from start to ranking", async () => {
  const { call, entries, start, wait } = setUp();
  const started = await start("ann");
  same(started.status, 200);
  same(started.body.milliseconds_left, 600_000);
  same(started.body.questions.length, 80);
  // The answers and the names of the tricks stay on the server.
  for (const sent of started.body.questions)
    same(Object.keys(sent).sort(), ["any_form", "choices", "estimate", "format", "question", "rtl", "units"]);

  const entry = started.body.entry;
  same((await call("ann", `/review?entry=${entry}`)).status, 409);
  wait(60_000);
  same((await call("ann", "/save", { entry, answers: rightAnswers(entries[0], 5) })).status, 200);
  const again = await start("ann");
  same([again.body.entry, again.body.milliseconds_left], [entry, 540_000]);
  same(again.body.answers.length, 5);

  same((await call("ann", "/finish", { entry, answers: rightAnswers(entries[0], 9) })).status, 200);
  // A second try can't improve the score.
  await call("ann", "/finish", { entry, answers: rightAnswers(entries[0], 80) });
  // Others may still take the same test, so all but the score waits for the results.
  same((await call("ann", `/review?entry=${entry}`)).body, {
    contest: id(1),
    title: "Practice contest",
    results_at: new Date(OPENS + 38 * HOUR).toISOString(),
    score: 45,
    points: { right: 5, wrong: -4, skipped: -4 },
    out: false,
  });
  same((await start("ann")).status, 409);

  // Bob leaves his test open. The answers saved in time still count.
  const other = (await start("bob")).body.entry;
  await call("bob", "/save", { entry: other, answers: rightAnswers(entries[1], 12) });
  same((await call("ann", `/ranking?contest=${id(1)}`)).status, 403);
  wait(38 * HOUR);
  const review = (await call("ann", `/review?entry=${entry}`)).body;
  same([review.out, review.score, review.right, review.reached], [true, 45, 9, 9]);
  same([review.questions.length, review.tricks.length, review.answers.length], [80, 80, 9]);
  ok(review.questions[0].answer);
  // Right answers have a solution too.
  ok(review.steps.slice(0, 9).some((steps: unknown) => steps));
  same((await call("ann", `/ranking?contest=${id(1)}`)).body.entries, [
    { name: "Leo", grade: 5, score: 60, missed: 0, you: false },
    { name: "Maya P.", grade: 5, score: 45, missed: 0, you: true },
  ]);
});

Deno.test("works out every question, but only once results are out", async () => {
  for (const stepsFail of [false, true]) {
    const { call, entries, start, wait } = setUp({}, stepsFail);
    const { entry } = (await start("ann")).body;
    const { questions } = entries[0];
    // The last answer is right, and all others are skipped.
    const last = questions.findLastIndex(({ name }) => name.startsWith("trick_"));
    const answers = questions.slice(0, last + 1).map(({ answer }, i) => (i === last ? answer : ""));
    await call("ann", "/finish", { entry, answers });
    const early = (await call("ann", `/review?entry=${entry}`)).body;
    same([early.steps, early.solutions, early.seconds, early.time], [undefined, undefined, undefined, undefined]);
    wait(38 * HOUR);
    const { steps, solutions, out } = (await call("ann", `/review?entry=${entry}`)).body;
    same([out, steps.length], [true, 80]);
    // Older apps read only the steps.
    same(solutions.map((x: Solution[] | null) => x?.[0].steps ?? null), steps);
    for (const [i, { name, question, exact }] of questions.entries()) {
      // These need nothing from the database, and plain ones have no steps.
      if (name === "warmup" || exact !== undefined) {
        same(steps[i], solvePlain(questions[i]));
        continue;
      }
      same(steps[i]?.[0].math, !stepsFail ? [question.replace(/\$$/, ` = ${questions[i].answer.slice(1)}`)] : undefined);
    }
  }
});

Deno.test("keeps the numbers of a problem on the server, for its steps", async () => {
  const code = "@var a = rand(10, 90)\n@var b = rand(10, 90)\n@question {a} + {b}\n" +
    "@read plus(a, b)\n@answer {a + b}\n@way\n@step Add {b} to {a}.";
  const version = { ...VERSIONS[0], trick: "sums", kind: "sums", from: 1, to: 80, makers: [maker("sums_easy", code)] };
  let asked: Question | undefined;
  while (!asked) asked = buildTest([version, ...VERSIONS], "middle").find(({ name }) => name === "sums");
  const [a, b] = asked.question.match(/\d+/g)!.map(Number);
  same(asked.made, { by: "sums_easy", numbers: { a, b } });
  const methods = new Map([["sums", { parts: version.makers }]]);
  same(stepsFor(methods, asked), [{ do: `Add ${b} to ${a}.`, math: [] }]);
  same("made" in withoutNumbers(asked), false);

  const { call, entries, start, wait } = setUp();
  const { entry, questions } = (await start("ann")).body;
  entries[0].questions = entries[0].questions.map((x) => ({ ...x, made: asked.made }));
  const again = (await start("ann")).body;
  same(again.questions, questions);
  for (const question of again.questions)
    same(Object.keys(question), ["question", "choices", "format", "units", "rtl", "any_form", "estimate"]);
  await call("ann", "/finish", { entry, answers: [] });
  wait(38 * HOUR);
  const review = (await call("ann", `/review?entry=${entry}`)).body;
  same(review.questions.length, 80);
  ok(!JSON.stringify(review).includes("sums_easy"));
});

Deno.test("gives everyone the same questions", async () => {
  const { call, entries, start } = setUp();
  same((await call("ann", "/start", { contest: id(1) })).status, 403);
  const [ann, bob] = [await start("ann"), await start("bob")];
  same(ann.body.questions, bob.body.questions);
  same(entries[0].questions, entries[1].questions);

});

Deno.test("doesn't count answers sent after time is up", async () => {
  const { call, entries, start, wait } = setUp();
  const { entry } = (await start("ann")).body;
  await call("ann", "/save", { entry, answers: rightAnswers(entries[0], 2) });
  wait(600_000 + 11_000);
  same((await call("ann", "/save", { entry, answers: rightAnswers(entries[0], 80) })).status, 409);
  await call("ann", "/finish", { entry, answers: rightAnswers(entries[0], 80) });
  same(entries[0].score, 10);
});

Deno.test("grades a test that was left open once its time is over", async () => {
  const { call, entries, start, wait } = setUp();
  const { entry } = (await start("ann")).body;
  await call("ann", "/save", { entry, answers: rightAnswers(entries[0], 4) });
  const listed = async () => (await call("ann", "")).body.contests[0].entry;
  wait(600_000);
  same(await listed(), { id: entry, finished: false, score: null });
  wait(11_000);
  same(await listed(), { id: entry, finished: true, score: 20 });
  same(entries[0].finished_at, new Date(Date.parse(entries[0].started_at) + 600_000).toISOString());
});

Deno.test("takes number sense answers in any order, but never changes one", async () => {
  const { call, entries, start } = setUp();
  const { entry, points } = (await start("ann")).body;
  same(points, NUMBER_SENSE_POINTS);
  const right = rightAnswers(entries[0], 80);
  const save = (changes: Record<number, string>) => call("ann", "/save", { entry, changes });
  same((await save({ 3: right[3] })).status, 200);
  await save({ 0: "$-1$", 5: right[5] });
  // Another try, and taking one back.
  await save({ 0: right[0], 3: "", 1: right[1] });
  const expected = ["$-1$", right[1], "", right[3], "", right[5]];
  same(entries[0].answers, expected);
  same((await start("ann")).body.answers, expected);
  await call("ann", "/finish", { entry, changes: { 0: right[0], 2: right[2] } });
  // Four right, one wrong and one skipped before the last answer.
  same([entries[0].score, entries[0].correct, entries[0].missed], [12, 4, 2]);
  for (const changes of [{ 80: "$1$" }, { "-1": "$1$" }, { x: "$1$" }, { 1: 5 }, "$1$", null])
    same((await call("ann", "/save", { entry, changes })).status, 422);
});

Deno.test("keeps the answers of two devices", async () => {
  const { call, entries, meanwhile, start } = setUp();
  const { entry } = (await start("ann")).body;
  const right = rightAnswers(entries[0], 80);
  await call("ann", "/save", { entry, changes: { 0: right[0], 1: right[1] } });
  await call("ann", "/save", { entry, changes: { 4: right[4] } });
  // Both save at the same moment.
  meanwhile.push((x) => x.answers = [...x.answers.slice(0, 2), right[2], "", right[4]]);
  same((await call("ann", "/save", { entry, changes: { 3: right[3] } })).status, 200);
  same(entries[0].answers, right.slice(0, 5));
  // One of them ends the test while the other saves.
  meanwhile.push((x) => x.finished_at = x.started_at);
  same((await call("ann", "/save", { entry, changes: { 5: right[5] } })).status, 409);
});

Deno.test("still takes all answers in order, from a page that was open before", async () => {
  const { call, entries, start } = setUp();
  const { entry } = (await start("ann")).body;
  const right = rightAnswers(entries[0], 5);
  await call("ann", "/save", { entry, answers: [right[0], "$$", right[2]] });
  await call("ann", "/save", { entry, answers: [right[0]] });
  same(entries[0].answers, [right[0], "", right[2]]);
  await call("ann", "/finish", { entry, answers: right });
  same([entries[0].answers.length, entries[0].score], [5, 25]);
});

Deno.test("keeps people out of what isn't theirs", async () => {
  const { call, start } = setUp();
  same((await call(null, `/ranking?contest=${id(1)}`)).status, 401);
  same((await start("cat")).status, 403);
  const { entry } = (await start("ann")).body;
  for (const path of ["/save", "/finish"])
    same((await call("bob", path, { entry, answers: [] })).status, 404);
  same((await call("bob", `/review?entry=${entry}`)).status, 404);
});

Deno.test("lists tournaments with the account's own test", async () => {
  const { call, entries, start, wait } = setUp();
  const listed = async (user: string | null) => (await call(user, "")).body.contests;
  const out = (await call(null, "")).body;
  same([out.student, out.contests[0].entry, out.contests[0].plan], [null, null, undefined]);
  const { entry } = (await start("ann")).body;
  same((await listed("ann"))[0].entry, { id: entry, finished: false, score: null });
  same((await listed("bob"))[0].entry, null);
  await call("ann", "/finish", { entry, answers: rightAnswers(entries[0], 3) });
  same((await listed("ann"))[0].entry, { id: entry, finished: true, score: 15 });
  wait(38 * HOUR + 14 * 24 * HOUR);
  same(await listed("ann"), []);

  const hidden = setUp({ hidden: true, testers: ["ann"] });
  for (const [user, count] of [[null, 0], ["bob", 0], ["ann", 1]] as const)
    same((await hidden.call(user, "")).body.contests.length, count);
});

Deno.test("keeps older students out of an easier test", async () => {
  const { call, start } = setUp({ level: "middle" });
  same((await start("ann")).status, 403);
  same((await call("ann", "")).body.contests[0].suits, false);
});

const codeIn = (mail: Mail) => /code is (\d{6})/.exec(mail.text)![1];

Deno.test("signs a student up with a code from the parent's email", async () => {
  const { accounts, call, codes, mails, names, start, students, wait } = setUp();
  const signUp = { name: " Mary Ann  Smith ", grade: 4, email: "Dana@Example.com" };
  const { status, body: { id } } = await call(null, "/code", signUp);
  same([status, mails[0].to], [200, "dana@example.com"]);
  // Nothing but the code's own row before the yes, and the code isn't in it.
  same([students.length, accounts.has("dana@example.com")], [2, false]);
  ok(!JSON.stringify(codes).includes(codeIn(mails[0])));

  const wrong = codeIn(mails[0]) === "000000" ? "000001" : "000000";
  same((await call(null, "/enter", { id, code: wrong })).status, 422);
  // The second time is for an answer that got lost.
  for (let i = 0; i < 2; i++)
    same(
      (await call(null, "/enter", { id, code: codeIn(mails[0]) })).body,
      { token: "sign in dana", student: "Mary Ann Smith" },
    );
  same((await call("dana", "")).body.student, { name: "Mary Ann Smith", grade: 4 });
  same(names.get("dana"), { name: "Mary Ann Smith", grade: 4 });
  same((await start("dana")).status, 200);
  same((await call("dana", "/code", signUp)).status, 409);

  // The second email goes out a day later, once.
  same(mails.length, 1);
  wait(24 * HOUR + 1);
  for (let i = 0; i < 2; i++) await call(null, "");
  same([mails.length, mails[1].to], [2, "dana@example.com"]);
  ok(mails[1].text.includes("Delete Mary's account: "));
  const token = /token=([\w-]+)/.exec(mails[1].text)![1];
  same((await call(null, `/permission?token=${token}`)).body, { name: "Mary Ann Smith", grade: 4 });
  same((await call(null, "/forget", { token })).status, 200);
  same([students.length, accounts.has("dana@example.com")], [2, false]);
  same((await call(null, `/permission?token=${token}`)).status, 404);
});

Deno.test("keeps the account of someone who signed in before signing up", async () => {
  const { call, mails, students } = setUp();
  const { id } = (await call("cat", "/code", { name: "Zoe", grade: 4, email: "dana@b.co" })).body;
  const code = codeIn(mails[0]);
  same((await call(null, "/enter", { id, code })).status, 403);
  same((await call("cat", "/enter", { id, code })).body, { token: null, student: "Zoe" });
  same([students[2].account_id, students[2].parent_email], ["cat", "dana@b.co"]);
});

Deno.test("takes a new family from the account's code to the parent's without a wait", async () => {
  const { call, mails, students, wait } = setUp();
  const email = "dana@example.com";
  const enter = async (user: string | null, id: string) =>
    (await call(user, "/enter", { id, code: codeIn(mails.at(-1)!) })).body;
  const account = (await call(null, "/code", { email })).body;
  same(await enter(null, account.id), { token: "sign in dana", student: null });

  const register = () => call("dana", "/code", { name: "Zoe", grade: 4, email });
  const { status, body } = await register();
  same(status, 200);
  // Each kind of code still has a minute between two.
  same([(await register()).status, (await call(null, "/code", { email })).status], [429, 429]);
  same([mails.length, mails[1].subject.startsWith("Parent's OK to compete")], [2, true]);
  ok(mails[1].text.includes("The student's account itself stays"));
  same(await enter("dana", body.id), { token: null, student: "Zoe" });
  same([students[2].account_id, students[2].parent_email], ["dana", email]);

  // Both kinds count for the day.
  const other = { email: "x@example.com" };
  for (let i = 0; i < 5; i++) {
    same((await call("cat", "/code", i % 2 ? other : { ...other, name: "Al", grade: 4 })).status, 200);
    wait(60_000);
  }
  same((await call(null, "/code", other)).status, 429);
});

Deno.test("signs in with a code, also for the first time", async () => {
  const { accounts, call, mails, students } = setUp();
  const { id } = (await call(null, "/code", { email: "ann@example.com" })).body;
  same(
    (await call(null, "/enter", { id, code: codeIn(mails[0]) })).body,
    { token: "sign in ann", student: "Maya Patel" },
  );
  const first = (await call(null, "/code", { email: "new@example.com" })).body;
  same(accounts.size, 2);
  same(
    (await call(null, "/enter", { id: first.id, code: codeIn(mails[1]) })).body,
    { token: "sign in new", student: null },
  );
  same([accounts.size, students.length], [3, 2]);

  // One student for each account: the second child isn't added.
  const other = setUp();
  const again = (await other.call(null, "/code", { name: "Zoe", grade: 3, email: "ann@example.com" })).body;
  const entered = await other.call(null, "/enter", { id: again.id, code: codeIn(other.mails[0]) });
  same([entered.body.student, other.students.length, other.mails.length], ["Maya Patel", 2, 1]);
});

Deno.test("signs a parent in to the account of their child, unless there are two", async () => {
  const { accounts, call, mails, students } = setUp();
  const signIn = async () => {
    const { id } = (await call(null, "/code", { email: "dana@b.co" })).body;
    return (await call(null, "/enter", { id, code: codeIn(mails.at(-1)!) })).body.token;
  };
  students[0].parent_email = "dana@b.co";
  same([await signIn(), accounts.size], ["sign in ann", 2]);

  const two = setUp();
  for (const student of two.students) student.parent_email = "dana@b.co";
  const { id } = (await two.call(null, "/code", { email: "dana@b.co" })).body;
  same(
    (await two.call(null, "/enter", { id, code: codeIn(two.mails[0]) })).body,
    { token: "sign in dana", student: null },
  );
});

Deno.test("changes the name and grade, but not in tests already taken", async () => {
  const { call, contest, entries, names, others, start, students, wait } = setUp();
  const { entry } = (await start("ann")).body;
  await call("ann", "/finish", { entry, answers: rightAnswers(entries[0], 2) });
  same(
    (await call("ann", "/student", { name: " Maya  Lee", grade: 6 })).body,
    { name: "Maya Lee", grade: 6 },
  );
  same([students[0].name, students[0].grade], ["Maya Lee", 6]);

  // The new grade gives no second test on the same day.
  others.push({ ...contest, id: id(2), level: "middle" });
  same((await call("ann", "/start", { contest: id(2) })).status, 409);

  wait(38 * HOUR);
  const { body } = await call("ann", `/ranking?contest=${id(1)}`);
  same([body.entries[0].name, body.entries[0].grade], ["Maya L.", 5]);

  // Without competitions too.
  for (const grade of [3, 8]) {
    same((await call("cat", "/student", { name: "Zoe", grade })).status, 200);
    same(names.get("cat"), { name: "Zoe", grade });
  }
  for (const grade of [2, 9])
    same((await call("cat", "/student", { name: "Zoe", grade })).status, 422);
  same((await call("cat", "/student", { name: "7", grade: 3 })).status, 422);
  same((await call(null, "/student", { name: "Zoe", grade: 3 })).status, 401);
});

Deno.test("says when no more emails can go out today, and doesn't count that code", async () => {
  const { call, codes, mailbox, mails } = setUp();
  const send = () => call(null, "/code", { name: "Zoe", grade: 4, email: "a@b.co" });
  mailbox.isFull = true;
  for (let i = 0; i < 2; i++) {
    const { status, body } = await send();
    same([status, body.detail.replace(/\d+/, "N")], [
      429,
      "We can't send more emails today. Try again after N PM Central Time",
    ]);
  }
  same(codes, []);
  mailbox.isFull = false;
  same([(await send()).status, mails.length], [200, 1]);
});

Deno.test("sends the second emails a few at a time, and leaves emails for codes", async () => {
  const { call, mailbox, mails, students, wait } = setUp();
  for (let i = 0; i < 25; i++) {
    students.push({ ...students[0], id: id(200 + i), account_id: `x${i}`, confirm_mail: null });
  }
  await call(null, "");
  same(mails.length, 0);
  wait(24 * HOUR + 1);
  await call(null, "");
  same(mails.length, 10);
  mailbox.today = 57;
  await call(null, "");
  same(mails.length, 13);
  mailbox.isFull = true;
  await call(null, "");
  mailbox.isFull = false;
  mailbox.today = 0;
  for (let i = 0; i < 3; i++) await call(null, "");
  same([mails.length, students.filter((x) => !x.confirm_mail).length], [25, 0]);
});

Deno.test("sends an email again when too many go out at once, but not when it is refused", async () => {
  const mail = { key: "code-1", to: "a@b.co", subject: "Hi", text: "Hi", html: "Hi" };
  const run = async (...answers: [number, unknown][]) => {
    const sent: RequestInit[] = [];
    const mailer = createMailer("key", (_, request) => {
      const [status, body] = answers[sent.push(request!) - 1];
      return Promise.resolve(Response.json(body, { status, headers: { "x-resend-daily-quota": "7" } }));
    }, [0, 0]);
    const result = await mailer.send(mail).catch((error: Error) => error);
    return { result, sent };
  };
  const busy: [number, unknown] = [429, { name: "rate_limit_exceeded" }];
  const { result, sent } = await run(busy, busy, [200, { id: "m1" }]);
  same([result, sent.length], [{ id: "m1", today: 7 }, 3]);
  // The key keeps the mail service from sending it twice.
  ok(sent.every(({ headers }) => (headers as Record<string, string>)["Idempotency-Key"] === "code-1"));
  ok(!(sent[0].body as string).includes("code-1"));

  const full = await run([429, { name: "daily_quota_exceeded" }]);
  same([full.result instanceof OutOfMail, full.sent.length], [true, 1]);
  const refused = await run([422, { name: "validation_error", message: "a@b.co" }]);
  ok(refused.result instanceof RefusedMail);
  same([(refused.result as Error).message, refused.sent.length], ["the mail service answered 422 validation_error", 1]);
});

const newsFor = (n: number, kind: News["kind"]): News => ({
  student_id: id(n),
  contest_id: id(1),
  kind,
  name: "Maya Patel",
  parent_email: `parent${n}@example.com`,
  mail_token: id(90),
  opens_at: "2027-02-19T15:00:00+00:00",
  tests: [{ subject: "number_sense", closes_at: "2027-02-21T01:50:00+00:00", minutes: 10 }],
});

Deno.test("reminds a parent, and says when results are out, without telling them", async () => {
  const { call, mails, news } = setUp();
  news.push(newsFor(11, "reminder"), newsFor(11, "results"));
  same((await call(null, "/mail", {})).body, { done: true });
  const [reminder, results] = mails;
  same(reminder.subject, "Number sense competition opens Friday, February 19");
  ok(reminder.text.startsWith(
    "Maya can start the test any time from Friday, February 19, 9 AM to Saturday, February 20, 7:50 PM " +
      "Central Time. It takes 10 minutes.\n\n",
  ));
  ok(results.text.includes("did in the competition that opened on Friday, February 19, and"));
  same(results.subject, "The competition results are out");
  for (const mail of mails) {
    ok(mail.text.includes("Maya ") && !mail.text.includes("Patel") && !mail.text.includes("play"));
    ok(mail.text.includes(`/tournament/mail-stop?token=${id(90)}`));
    ok(mail.headers!["List-Unsubscribe"].endsWith(`/contest/mail-stop?token=${id(90)}>`));
  }
  ok(reminder.key !== results.key);
});

Deno.test("names each test of the competition in the reminder", async () => {
  const { call, mails, news } = setUp();
  const reminder = newsFor(11, "reminder");
  const math = { subject: "math" as const, closes_at: "2027-02-21T01:20:00+00:00", minutes: 40 };
  news.push({ ...reminder, tests: [...reminder.tests, math] }, { ...reminder, tests: [math] });
  await call(null, "/mail", {});
  same(mails.map(({ subject }) => subject), [
    "Number sense and general math competition opens Friday, February 19",
    "General math competition opens Friday, February 19",
  ]);
  ok(mails[0].text.startsWith(
    "Maya can take one test or both. They open on Friday, February 19, at 9 AM Central Time.\n\n" +
      "Number sense: 10 minutes, start by Saturday, February 20, 7:50 PM.\n\n" +
      "General math: 40 minutes, start by Saturday, February 20, 7:20 PM.\n\n",
  ));
  ok(mails[1].text.includes("to Saturday, February 20, 7:20 PM Central Time. It takes 40 minutes."));
});

Deno.test("names the day once when a competition is on one day", async () => {
  const { call, mails, news } = setUp();
  const tests = [{ subject: "math" as const, closes_at: "2027-02-19T22:20:00+00:00", minutes: 40 }];
  news.push({ ...newsFor(11, "reminder"), tests });
  await call(null, "/mail", {});
  ok(mails[0].text.includes("from Friday, February 19, 9 AM to 4:20 PM Central Time. It takes"));
});

Deno.test("leaves emails for codes, and tries only what can still arrive again", async () => {
  const { call, mailbox, mails, news } = setUp();
  const send = () => call(null, "/mail", {});
  news.push(...[1, 2, 3, 4, 5].map((n) => newsFor(n, "reminder")));
  mailbox.isFull = true;
  await send();
  same([mails.length, news.length], [0, 5]);
  mailbox.isFull = false;
  mailbox.refuses = "parent1@example.com";
  mailbox.today = 58;
  await send();
  same([mails.map(({ to }) => to), news.length], [["parent2@example.com", "parent3@example.com"], 2]);
});

Deno.test("stops the competition emails with one request from a mail app, and allows them again", async () => {
  const { call, stopped } = setUp();
  same((await call(null, `/mail-stop?token=${id(90)}`, {})).body, { stopped: true });
  ok(stopped.get(id(90)));
  same((await call(null, `/mail-allow?token=${id(90)}`, {})).body, { stopped: false });
  same(stopped.get(id(90)), null);
  same((await call(null, `/mail-stop?token=${id(91)}`, {})).status, 404);
  // Mail scanners open links.
  same((await call(null, `/mail-stop?token=${id(90)}`)).status, 401);
});

Deno.test("limits codes and guesses, and forgets them", async () => {
  const { call, codes, mails, wait } = setUp({
    closes_at: new Date(OPENS + 400 * HOUR).toISOString(),
    results_at: new Date(OPENS + 401 * HOUR).toISOString(),
  });
  const send = () => call(null, "/code", { name: "Zoe", grade: 4, email: "a@b.co" });
  const { id } = (await send()).body;
  same((await send()).status, 429);
  const code = codeIn(mails[0]);
  for (let i = 0; i < 5; i++) same((await call(null, "/enter", { id, code: "no" })).status, 422);
  same((await call(null, "/enter", { id, code })).status, 429);

  wait(60_000);
  const second = (await send()).body.id;
  wait(15 * 60_000);
  same((await call(null, "/enter", { id: second, code: codeIn(mails[1]) })).status, 410);
  for (let i = 0; i < 4; i++) {
    same((await send()).status, i < 3 ? 200 : 429);
    wait(60_000);
  }
  wait(24 * HOUR);
  await call(null, "");
  same(codes, []);
  same((await send()).status, 200);
});

Deno.test("takes sign-ups only with a name, a grade and an email, for a tournament", async () => {
  const { call, wait } = setUp();
  const good = { name: "Zoë O’Neil-Díaz Jr.", grade: 8, email: "a@b.co" };
  for (const bad of [
    { name: "Free money at http://x.co" },
    { name: "Visit evil.com now" },
    { name: "x".repeat(41) },
    { name: "<b>Al</b>" },
    { name: null },
    { grade: 2 },
    { grade: 9 },
    { grade: "5" },
    { email: "a@b" },
    { email: "a@b.co, c@d.co" },
  ]) same((await call(null, "/code", { ...good, ...bad })).status, 422, JSON.stringify(bad));
  same((await call(null, "/code", good)).status, 200);
  same(readName(good.name), "Zoë O'Neil-Díaz Jr.");
  wait(38 * HOUR);
  same((await call(null, "/code", good)).status, 403);

  // While it is hidden, a tester can sign up with or without being signed in.
  const hidden = setUp({ hidden: true, testers: ["cat"] });
  same((await hidden.call(null, "/code", good)).status, 403);
  hidden.accounts.set("cat@b.co", "cat");
  same((await hidden.call(null, "/code", { ...good, email: "cat@b.co" })).status, 200);
});

Deno.test("gives the membership for free with an access code, without a student too", async () => {
  const { access, call, start } = setUp({ members_only: true });
  const use = async (user: string | null, code: unknown) =>
    (await call(user, "/access", { code })).status;
  same([await use(null, "7KQ4XWPD"), (await start("ann")).status], [401, 402]);
  for (const [answer, status] of [["wrong", 422], ["ended", 410], ["full", 409], ["wait", 429]] as const) {
    access.use = answer;
    same([await use("ann", "7KQ4XWPD"), (await start("ann")).status], [status, 402]);
  }
  same([await use("ann", 5), access.given], [429, ""]);
  access.use = "used";
  same([await use("ann", " 7kq4-xwpd "), access.given], [200, "7KQ4XWPD"]);
  same((await call("ann", "")).body.member, true);
  same((await start("ann")).status, 200);
  same([await use("cat", "7KQ4XWPD"), (await call("cat", "")).body.member], [200, true]);
});

Deno.test("counts what was paid on the website only there, and free access in the iPhone app too", async () => {
  const { call, free, join } = setUp({ members_only: true });
  const isMember = async (app?: string) => {
    const [list, progress] = [await call("ann", "", undefined, app), await call("ann", "/progress", undefined, app)];
    same(list.body.member, progress.body.member);
    return list.body.member;
  };
  same([await isMember(), await isMember("ios")], [false, false]);
  join();
  same([await isMember(), await isMember("ios")], [true, false]);
  same((await call("ann", "/start", { contest: id(1) }, "ios")).status, 402);
  same((await call("ann", "/practice", {}, "ios")).status, 402);
  free.set("ann", new Date(OPENS + HOUR).toISOString());
  same(await isMember("ios"), true);
});

Deno.test("can keep new tests to print for members, but never the ones already made", async () => {
  const { access, call, join } = setUp();
  const make = () => call("ann", "/prints", { level: "middle" });
  const { id } = (await make()).body;
  access.locksPrints = true;
  same((await make()).status, 402);
  const { locked, tests } = (await call("ann", "/prints")).body;
  same([locked, tests.length, (await call("ann", `/prints?id=${id}`)).status], [true, 1, 200]);
  join();
  same([(await call("ann", "/prints")).body.locked, (await make()).status], [false, 200]);
});

const DAY = 24 * HOUR;
/** Noon in Texas on a day after the contest opens. */
const noon = (day: number) => new Date(OPENS + 3 * HOUR + day * DAY).toISOString();
const quizOn = (day: number, trick: string, misses: number): Round => ({ at: noon(day), trick, misses });
const contestOn = (day: number, ...tricks: string[]): Round => ({
  at: noon(day),
  missed: new Map(tricks.map((trick) => [trick, 1])),
});
/** Given newest first, as the database does. */
const listOn = (day: number, ...rounds: Round[]) =>
  tricksToFix(rounds.reverse(), (trick) => trick !== "estimate", Date.parse(noon(day)) + HOUR);

Deno.test("takes a trick off the list after one round, whatever the score", () => {
  same(listOn(0, quizOn(0, "a", 0)), []);
  same(listOn(0, quizOn(0, "a", 4)), ["a"]);
  same(listOn(1, quizOn(0, "a", 4), quizOn(1, "a", 20)), []);
  same(listOn(1, contestOn(0, "a", "b", "estimate"), quizOn(1, "a", 20)), ["b"]);
  // A later miss puts it back.
  same(listOn(2, quizOn(0, "a", 4), quizOn(1, "a", 20), quizOn(2, "a", 5)), ["a"]);
  same(listOn(2, quizOn(0, "a", 4), quizOn(1, "a", 0), contestOn(2, "a")), ["a"]);
});

Deno.test("lists few tricks, the most missed lately, and forgets old misses", () => {
  const many = Array.from({ length: 40 }, (_, i) => `t${i}`);
  same(listOn(0, contestOn(0, ...many)).length, MOST_TRICKS);
  same(listOn(9, contestOn(0, "a"), contestOn(7, "b"), quizOn(8, "c", 9)), ["c", "b", "a"]);
  same(listOn(29, contestOn(0, "a")), ["a"]);
  same(listOn(31, contestOn(0, "a")), []);
  // A cleared trick stays cleared once the misses before it are forgotten.
  same(listOn(35, contestOn(0, "a"), quizOn(20, "a", 9)), []);
});

Deno.test("gets shorter with every practice of the day, and fills up the next day", () => {
  const missed = contestOn(0, "a", "b", "c", "d", "e", "f", "g");
  const practices = ["a", "b"].map((trick) => quizOn(1, trick, 3));
  same(listOn(1, missed, ...practices), ["c", "d", "e"]);
  same(listOn(2, missed, ...practices), ["c", "d", "e", "f", "g"]);
  // One that wasn't shown leaves the list as it is.
  same(listOn(1, missed, quizOn(1, "g", 3)), ["a", "b", "c", "d", "e"]);
});

const quizOf = (answers: string[], any_form: boolean | undefined = false): Quiz => ({
  trick: "times_5",
  created_at: new Date(OPENS).toISOString(),
  problems: ["$1$", "$2$", "$3$", "$4$", "$5$", "$6$"].map((answer) => ({ answer, any_form })),
  answers,
});

Deno.test("counts the misses of a quiz below 80%", () => {
  const missesOf = (quiz: Quiz) => (readQuiz(quiz) as { misses: number }).misses;
  // The questions after the last answer were never reached.
  same(missesOf(quizOf(["$$", "$2$"])), 1);
  same(missesOf(quizOf(["$1$", "$2$", "$3$", "$4$", "$9$"])), 0);
  same(missesOf(quizOf(["$1$", "$2$", "$3$", "$9$", "$9$"])), 2);
  const old = quizOf(["$9$"]);
  same(missesOf({ ...old, problems: [{ answer: "$1$" } as NonNullable<Quiz["problems"]>[0]] }), 0);
  same(missesOf({ ...old, problems: null, answers: null }), 0);
});

Deno.test("counts what was missed in a contest, up to the last answer", () => {
  const questions = ["a", "b", "a", "c"].map((name) => ({ name, answer: "$1$" }) as Question);
  const round = readContest(noon(0), questions, ["$2$", "$1$", "$$", "$$"]);
  same("missed" in round && [...round.missed], [["a", 1]]);
});

Deno.test("shows members what to practice, but nothing of a contest before its results", async () => {
  const { call, entries, join, quizzes, start, wait } = setUp();
  same((await call(null, "/progress")).status, 401);
  quizzes.push(quizOf(["$1$", "$5$"]));
  const { entry } = (await start("ann")).body;
  await call("ann", "/finish", { entry, answers: ["$1.5$"] });

  same((await call("ann", "/progress")).body, { member: false, needs_student: false });
  join();
  same((await call("cat", "/progress")).body, { member: false, needs_student: false });
  same((await call("ann", "/progress")).body, {
    member: true,
    name: "Maya Patel",
    to_fix: [{ trick: "times_5" }],
    tests: [],
    math_tests: [],
    practice: { questions: 80, minutes: 10, running: false, tests: [], older: [] },
    math_practice: { questions: 50, minutes: 40, running: false, tests: [], older: [] },
  });

  wait(38 * HOUR);
  quizzes.push({
    trick: "times_5",
    created_at: new Date(OPENS + 38 * HOUR).toISOString(),
    problems: null,
    answers: null,
  });
  const later = (await call("ann", "/progress")).body;
  same(later.to_fix, [{ trick: entries[0].questions[0].name }]);
  same(later.tests, [{ entry, opens_at: new Date(OPENS).toISOString(), score: -4 }]);
  same((await call("bob", "/progress")).body.to_fix, []);
});

Deno.test("runs a general math contest beside number sense", async () => {
  const { call, contest, entries, join, others, start, students, wait } = setUp({
    subject: "math",
    level: "middle",
    minutes: 40,
  });
  for (const student of students) student.grade = 7;
  others.push({ ...contest, id: id(2), subject: "number_sense", minutes: 10 });
  const { status, body } = await start("ann");
  same(
    [status, body.milliseconds_left, body.questions.length, body.points],
    [200, 2_400_000, 50, MATH_POINTS],
  );
  for (const hidden of ["name", "answer", "written"]) ok(!(hidden in body.questions[0]));
  // The other subject has its own test, for the same student.
  same((await call("ann", "/start", { contest: id(2) })).status, 200);
  entries.pop();

  type Listed = { id: string; questions: number; suits: boolean };
  const { contests, math_contests } = (await call("ann", "")).body;
  same(contests.map((x: Listed) => [x.id, x.questions]), [[id(2), 80]]);
  same(math_contests.map((x: Listed) => [x.id, x.questions, x.suits]), [[id(1), 50, true]]);

  // Both get 10 points. Bob had none wrong, and what he skipped doesn't matter.
  const { questions } = entries[0];
  const right = (i: number) => questions[i].answer;
  const wrong = (i: number) => right(i) === "A" ? "B" : "A";
  await call("ann", "/save", { entry: body.entry, changes: { 0: wrong(0) } });
  await call("ann", "/finish", {
    entry: body.entry,
    answers: [...[0, 1, 2, 3].map(right), ...[4, 5, 6, 7, 8].map(wrong)],
  });
  const { entry } = (await start("bob")).body;
  same(entries[1].questions, questions);
  await call("bob", "/finish", { entry, changes: { 10: right(10), 11: right(11) } });
  same((await call("ann", `/review?entry=${body.entry}`)).body.out, false);

  wait(38 * HOUR);
  const ranking = (await call("ann", `/ranking?contest=${id(1)}`)).body;
  type Ranked = { name: string; score: number; missed: number };
  same(ranking.entries.map((x: Ranked) => [x.name, x.score, x.missed]), [["Leo", 10, 0], ["Maya P.", 10, 5]]);
  const review = (await call("ann", `/review?entry=${body.entry}`)).body;
  same([review.score, review.points], [10, MATH_POINTS]);
  ok(review.steps[4]);
  join();
  const progress = (await call("ann", "/progress")).body;
  same([progress.tests, progress.math_tests.map(({ score }: Ranked) => score)], [[], [10]]);
});

Deno.test("keeps each general math contest to the grades of its level", async () => {
  const middle = setUp({ subject: "math", level: "middle", minutes: 40 });
  same((await middle.start("ann")).status, 403);
  const elementary = setUp({ subject: "math", level: "elementary", minutes: 40 });
  same((await elementary.start("ann")).status, 200);
});

Deno.test("keeps how long each question took", async () => {
  const { call, entries, start, wait } = setUp();
  const { entry, seconds: none } = (await start("ann")).body;
  same(none, []);
  const answers = rightAnswers(entries[0], 2);
  wait(40_000);
  await call("ann", "/save", { entry, changes: { 0: answers[0] }, seconds: [12.4, 20] });
  // A second device knows less, and nonsense changes nothing.
  await call("ann", "/save", { entry, changes: { 1: answers[1] }, seconds: [3, "x", 1e9, -4, null] });
  await call("ann", "/save", { entry, changes: {}, seconds: "nonsense" });
  // The app from before doesn't send any.
  await call("ann", "/save", { entry, changes: {} });
  const saved = (await start("ann")).body.seconds;
  same([saved.length, saved.slice(0, 5)], [80, [12, 20, 600, 0, 0]]);
  await call("ann", "/finish", { entry, changes: {}, seconds: [12, 25] });
  wait(38 * HOUR);
  const review = (await call("ann", `/review?entry=${entry}`)).body;
  same([review.time, review.seconds.slice(0, 3)], [40, [12, 25, 600]]);
});

Deno.test("gives members practice tests, with the solutions right after", async () => {
  const { call, entries, join, start, wait } = setUp();
  const practice = (user: string | null = "ann") => call(user, "/practice", {});
  same([(await practice(null)).status, (await practice()).status], [401, 402]);
  join();
  same((await practice("cat")).status, 402);

  // Its questions stay secret until its results are out.
  const contest = (await start("bob")).body.questions as Question[];
  const secret = new Set(contest.map(({ question }) => question));
  const { status, body } = await practice();
  same([status, body.milliseconds_left, body.questions.length], [200, 600_000, 80]);
  ok(body.questions.every((x: Question) => !secret.has(x.question)));
  for (const hidden of ["name", "answer", "exact"]) ok(!(hidden in body.questions[0]));

  // Leaving and coming back goes on with the same test.
  wait(60_000);
  await call("ann", "/save", { entry: body.entry, answers: ["$1.5$"] });
  const again = (await practice()).body;
  same([again.entry, again.milliseconds_left, again.answers], [body.entry, 540_000, ["$1.5$"]]);
  const running = (await call("ann", "/progress")).body;
  same([running.practice.running, running.practice.tests, running.to_fix], [true, [], []]);
  same((await call("ann", `/review?entry=${body.entry}`)).status, 409);

  await call("ann", "/finish", { entry: body.entry, answers: ["$1.5$"] });
  const review = (await call("ann", `/review?entry=${body.entry}`)).body;
  same([review.contest, review.out, review.score, review.missed], [null, true, -4, 1]);
  same((await call("bob", `/review?entry=${body.entry}`)).status, 404);
  const { practice: past, tests, to_fix } = (await call("ann", "/progress")).body;
  const { started_at, questions } = entries.find(({ id }) => id === body.entry)!;
  same(past.tests, [{ entry: body.entry, started_at, score: -4 }]);
  same([past.running, tests], [false, []]);
  same(to_fix, [{ trick: questions[0].name }]);
  // It takes no part in the contest.
  same((await call("ann", "")).body.contests[0].entry, null);
});

Deno.test("gives members general math tests for their grade", async () => {
  const { call, entries, join, kinds, students, wait } = setUp();
  join();
  const practice = (body: object = { subject: "math" }) => call("ann", "/practice", body);
  // Bob is in grade 5.
  const young = (await call("bob", "/practice", { subject: "math" })).body;
  same([kinds.pop(), young.questions.length, young.points], ["elementary_math", 50, MATH_POINTS]);
  same((await call("bob", "/progress")).body.math_practice.running, true);
  const ann = students.find((x) => x.account_id === "ann")!;
  ann.grade = 7;
  same((await practice({ subject: "science" })).status, 422);

  const { status, body } = await practice();
  same([status, body.milliseconds_left, body.questions.length], [200, 2_400_000, 50]);
  same(kinds.at(-1), "math");
  for (const hidden of ["name", "answer", "written"]) ok(!(hidden in body.questions[0]));
  // Another subject can run beside it, and each goes on by itself.
  const other = (await practice({})).body;
  same(other.questions.length, 80);
  same((await practice()).body.entry, body.entry);
  const running = (await call("ann", "/progress")).body;
  same([running.math_practice.running, running.practice.running], [true, true]);

  // Two right, one wrong and one skipped.
  const { questions } = entries.find(({ id }) => id === body.entry)!;
  const wrong = questions[2].answer === "A" ? "B" : "A";
  const answers = [questions[0].answer, "", wrong, questions[3].answer];
  // Any answer can change or be taken back.
  same(body.points, MATH_POINTS);
  await call("ann", "/save", { entry: body.entry, changes: { 0: wrong, 1: "A", 4: "C" } });
  await call("ann", "/save", { entry: body.entry, changes: { 1: "", 4: "" } });
  wait(60_000);
  await call("ann", "/finish", { entry: body.entry, answers });
  const review = (await call("ann", `/review?entry=${body.entry}`)).body;
  same([review.title, review.score, review.right, review.missed], ["General math practice test", 8, 2, 2]);
  same(review.points, MATH_POINTS);
  same(review.marks.slice(0, 5), ["right", "skipped", "wrong", "right", "not reached"]);
  // These are warm-ups, which show only their answer here.
  same(review.steps.slice(0, 4), [null, null, null, null]);
  const after = (await call("ann", "/progress")).body;
  same(after.math_practice.tests.map(({ score }: Entry) => score), [8]);
  same([after.math_practice.running, after.practice.running, after.practice.tests], [false, true, []]);
});

Deno.test("grades a practice test that was left open, and starts another", async () => {
  const { call, entries, join, wait } = setUp();
  join();
  const start = async () => (await call("ann", "/practice", {})).body.entry;
  const first = await start();
  await call("ann", "/save", { entry: first, answers: rightAnswers(entries[0], 3) });
  wait(600_000 + 11_000);
  same((await call("ann", "/save", { entry: first, answers: [] })).status, 409);
  const scores = async () =>
    (await call("ann", "/progress")).body.practice.tests.map(({ score }: Entry) => score);
  same(await scores(), [15]);
  ok(await start() !== first);
  same([entries[0].score, !!entries[0].finished_at], [15, true]);
  // The second one was only opened.
  wait(600_000 + 11_000);
  same(await scores(), [15]);
});

Deno.test("keeps only the latest practice tests, and the scores of the others", async () => {
  const { call, entries, join, wait } = setUp();
  join();
  const take = async (answers = ["$1.5$"]) => {
    const { status, body } = await call("ann", "/practice", {});
    if (status === 200) await call("ann", "/finish", { entry: body.entry, answers });
    wait(60_000);
    return status;
  };
  for (let i = 0; i < KEPT_PRACTICES; i++) same(await take(i === 1 ? [] : undefined), 200);
  const [oldest] = entries;
  same([await take(), entries.length], [429, KEPT_PRACTICES]);
  wait(DAY);
  same([await take(), entries.length, entries.includes(oldest)], [200, KEPT_PRACTICES, false]);
  const older = async () => (await call("ann", "/progress")).body.practice.older;
  const kept = [{ taken_at: oldest.started_at, score: -4 }];
  same(await older(), kept);
  // The second one had no answers, so it says nothing.
  same([await take(), await older()], [200, kept]);
});

Deno.test("makes tests to print for anyone who is signed in, and keeps them", async () => {
  const { call, prints, wait } = setUp();
  const make = (user: string | null, level: string) => call(user, "/prints", { level });
  same([(await make(null, "middle")).status, (await call(null, "/prints")).status], [401, 401]);
  same((await call("ann", "/prints")).body, { tests: [], worksheets: [], locked: false });
  same((await make("ann", "high")).status, 422);

  const { status, body: test } = await make("ann", "middle");
  same([status, test.subject, test.level, test.questions.length], [200, "number_sense", "middle", TEST_LENGTH]);
  ok(test.questions.every(({ answer }: Question) => answer));
  const { id, subject, level, created_at } = test;
  same((await call("ann", "/prints")).body, {
    tests: [{ id, subject, level, created_at, length: TEST_LENGTH }],
    worksheets: [],
    locked: false,
  });
  // It stays the same test, and nobody else's.
  const { steps, solutions: _, ...again } = (await call("ann", `/prints?id=${id}`)).body;
  same(again, test);
  same(steps.length, TEST_LENGTH);
  test.questions.forEach(({ name, exact }: Question, i: number) => {
    if (name === "warmup" || exact !== undefined) same(steps[i], solvePlain(test.questions[i]));
  });
  same((await call("bob", `/prints?id=${id}`)).status, 404);
  same((await call("ann", "/prints?id=1")).status, 422);

  prints.push(...Array.from({ length: MOST_PRINTS_A_DAY - 1 }, (_, i) => ({ ...prints[0], id: `${i}` })));
  same([(await make("ann", "middle")).status, (await make("cat", "middle")).status], [429, 200]);
  wait(DAY - 1);
  same((await make("ann", "middle")).status, 429);
  wait(1);
  same((await make("ann", "middle")).status, 200);
});

Deno.test("makes general math tests to print", async () => {
  const { call, kinds } = setUp();
  const make = (body: object) => call("ann", "/prints", body);
  same((await make({ subject: "science" })).status, 422);
  await make({ level: "middle" });
  const { status, body: test } = await make({ subject: "math" });
  same([status, test.subject, test.level, test.questions.length], [200, "math", "middle", MATH_LENGTH]);
  const { body: young } = await make({ subject: "math", level: "elementary" });
  same([young.subject, young.level, young.questions.length], ["math", "elementary", MATH_LENGTH]);
  same(kinds.slice(-2), ["math", "elementary_math"]);
  same((await make({ subject: "math", level: "high" })).status, 422);
  ok(test.questions.every(({ choices, answer }: Question) => choices?.length === 5 && /^[A-E]$/.test(answer)));
  const { tests } = (await call("ann", "/prints")).body;
  same(tests.map((x: Print) => x.subject), ["math", "math", "number_sense"]);
  const { steps, solutions: _, ...again } = (await call("ann", `/prints?id=${test.id}`)).body;
  same(again, test);
  same(steps.length, MATH_LENGTH);
  ok(steps.some(Boolean));
});

Deno.test("deletes a test to print, but nobody else's", async () => {
  const { call } = setUp();
  const { id } = (await call("ann", "/prints", { level: "middle" })).body;
  same((await call("bob", "/prints/delete", { id })).status, 404);
  same((await call("ann", "/prints/delete", { id })).status, 200);
  same((await call("ann", `/prints?id=${id}`)).status, 404);
  same((await call("ann", "/prints")).body.tests, []);
});

Deno.test("gives members custom quizzes on screen, with new questions each time", async () => {
  const { call, free, prints, quizEntries, wait } = setUp();
  const topics = [{ name: "times_5", count: 4 }, { name: "estimating_sums", count: 2 }];
  const add = (user: string, body: object = { topics }) => call(user, "/quizzes", body);
  const list = async (user = "ann") => (await call(user, "/quizzes")).body.quizzes;
  same((await add("ann")).status, 402);
  free.set("ann", new Date(OPENS + 999 * HOUR).toISOString());
  for (const [name, count] of [["secret_part", 5], ["times_5", 21]])
    same((await add("ann", { topics: [{ name, count }] })).status, 422);
  const { id: quiz } = (await add("ann")).body;
  same([prints, await list("bob")], [[], []]);
  same(await list(), [{ id: quiz, topics, level: "middle", shuffled: false, taken: [] }]);

  const start = (user = "ann") => call(user, "/quizzes/start", { id: quiz });
  same((await start("bob")).status, 404);
  const { body: running } = await start();
  const { entry } = running;
  same(running.questions.map((x: { estimate: boolean }) => x.estimate), [false, false, false, false, true, true]);
  ok(running.questions.every((x: object) => !("answer" in x) && !("name" in x) && !("exact" in x)));

  const right = quizEntries[0].questions.map(({ answer }) => answer);
  const save = (changes: object, user = "ann") => call(user, "/quizzes/save", { entry, changes });
  same((await save({ 0: "$1$" }, "bob")).status, 404);
  await save({ 0: "$1$", 2: right[2] });
  // Unlike in number sense, an answer can change.
  await save({ 0: right[0] });
  const { body: again } = await start();
  same(again, { ...running, answers: [right[0], "", right[2]] });
  const review = (user = "ann") => call(user, `/quizzes/review?entry=${entry}`);
  same((await review()).status, 409);
  same((await list())[0].taken[0].finished, false);

  // However long it takes.
  wait(100 * HOUR);
  same((await call("ann", "/quizzes/finish", { entry, changes: { 1: right[1], 4: right[4] } })).status, 200);
  same((await save({ 3: right[3] })).status, 409);
  const { body: results } = await review();
  same(results.marks, ["right", "right", "right", "skipped", "right", "skipped"]);
  same([results.right, results.missed, results.topics, results.quiz], [4, 2, topics, quiz]);
  ok(results.questions.every((x: Question) => x.answer && !x.made));
  same(results.solutions.length, 6);
  same((await review("bob")).status, 404);
  const [{ started_at: _, ...taken }] = (await list())[0].taken;
  same(taken, { entry, finished: true, correct: 4, length: 6 });

  const { body: next } = await start();
  ok(next.entry !== entry && !next.answers.length);
  ok(JSON.stringify(next.questions) !== JSON.stringify(running.questions));

  // What was started or taken stays open.
  free.delete("ann");
  same([(await start()).status, (await review()).status], [200, 200]);
  await call("ann", "/quizzes/finish", { entry: next.entry, changes: {} });
  same((await start()).status, 402);

  same((await call("bob", "/quizzes/delete", { id: quiz })).status, 404);
  same((await call("ann", "/quizzes/delete", { id: quiz })).status, 200);
  same([await list(), (await review()).status], [[], 404]);
});

Deno.test("keeps the school of a custom quiz for each time it is taken", async () => {
  const { call, free } = setUp();
  free.set("ann", new Date(OPENS + 999 * HOUR).toISOString());
  const topics = [{ name: "times_5", count: 20 }];
  const { id } = (await call("ann", "/quizzes", { topics, level: "elementary" })).body;
  const { questions } = (await call("ann", "/quizzes/start", { id })).body;
  same(questions.length, 20);
  ok(questions.every((x: Question) => parseInt(x.question.replace("$", "")) < 100));
});

Deno.test("limits custom quizzes against abuse", async () => {
  const { call, free, wait } = setUp();
  free.set("ann", new Date(OPENS + 999 * HOUR).toISOString());
  const add = () => call("ann", "/quizzes", { topics: [{ name: "times_5", count: 1 }] });
  const { id } = (await add()).body;
  for (let i = 1; i < MOST_SAVED_QUIZZES; i++) same((await add()).status, 200);
  same((await add()).status, 409);
  // The oldest one comes first once it is taken.
  wait(HOUR);
  const start = () => call("ann", "/quizzes/start", { id });
  await start();
  same((await call("ann", "/quizzes")).body.quizzes[0].id, id);
  for (let i = 0; i < MOST_QUIZZES_A_DAY; i++)
    await call("ann", "/quizzes/finish", { entry: (await start()).body.entry, changes: {} });
  same((await start()).status, 429);
  wait(25 * HOUR);
  same((await start()).status, 200);
});

Deno.test("counts a custom quiz as a round of each topic that was tried", () => {
  const questions = ["a", "a", "b", "b", "c"].map((name) => ({ ...question("$1$"), name }));
  const rounds = readCustomQuiz("2027-01-01", questions, ["$1$", "$1$", "$1$", "$2$"]);
  same(rounds, [
    { at: "2027-01-01", trick: "a", misses: 0 },
    { at: "2027-01-01", trick: "b", misses: 1 },
  ]);
});

Deno.test("makes worksheets with problems of the topics that someone picked", async () => {
  const { access, call } = setUp();
  const make = (topics: unknown, shuffled = false) => call("ann", "/prints", { topics, shuffled });
  const topics = [{ name: "times_5", count: 12 }, { name: "estimating_sums", count: 3 }, { name: "times_6", count: 9 }];
  const { status, body: sheet } = await make(topics);
  same([status, sheet.subject, sheet.level, sheet.topics, sheet.shuffled], [200, "worksheet", null, topics, false]);
  const names = sheet.questions.map(({ name }: Question) => name);
  same(names, topics.flatMap(({ name, count }) => Array(count).fill(name)));
  // The numbers that made a problem stay on the server.
  ok(sheet.questions.every((x: Question) => !x.made && x.answer));
  ok(sheet.questions.slice(12, 15).every((x: Question) => x.exact !== undefined));

  same((await call("ann", `/prints?id=${sheet.id}`)).body, sheet);
  const { tests, worksheets } = (await call("ann", "/prints")).body;
  same([tests, worksheets.length, worksheets[0].topics, worksheets[0].length], [[], 1, topics, 24]);

  const mixed = (await make(topics, true)).body.questions.map(({ name }: Question) => name);
  same(mixed.toSorted(), names.toSorted());
  ok(mixed.join() !== names.join());

  const easy = [{ name: "times_5", count: 30 }, { name: "estimating_sums", count: 5 }];
  const { body } = await call("ann", "/prints", { topics: easy, level: "elementary" });
  same([body.level, body.questions.length], [null, 35]);
  ok(body.questions.slice(0, 30).every((x: Question) => parseInt(x.question.replace("$", "")) < 100));

  const wrong = [
    [],
    "times_5",
    [null],
    [{ name: "times_5", count: 51 }],
    [{ name: "times_5", count: 30 }, { name: "times_6", count: 21 }],
    [{ name: "times_5", count: 0 }],
    [{ name: "times_5", count: 1.5 }],
    [{ name: "times_5", count: 5 }, { name: "times_5", count: 5 }],
    [{ name: "secret_part", count: 5 }],
    [{ name: "nothing", count: 5 }],
  ];
  for (const topics of wrong) same((await make(topics)).status, 422);
  const many = ["a", "b", "c", "d", "e", "f"].map((name) => ({ name, count: 5 }));
  same([readTopics(many.slice(1))?.length, readTopics(many)], [5, null]);
  access.locksPrints = true;
  same((await make(topics)).status, 402);
});

Deno.test("gives drawings only to apps that can show them", async () => {
  const { access, call, entries, join, wait } = setUp();
  access.hasDrawings = true;
  join();
  const drawnIn = ({ questions }: { questions: Question[] }) => questions.filter(({ figure }) => figure).length;
  const practice = (body: object = {}) => call("ann", "/practice", { subject: "math", ...body });
  const old = (await practice()).body;
  same([old.questions.length, drawnIn(old)], [MATH_LENGTH, 0]);
  await call("ann", "/finish", { entry: old.entry, answers: [] });

  const { status, body: test } = await practice({ figures: 1 });
  same(status, 200);
  ok(drawnIn(test) > 0);
  // The same words can be asked with other drawings, but nothing outside the drawing tells its numbers.
  const { figure, question } = test.questions.find((x: Question) => x.figure);
  same([question, figure.items.length], ["How long is the whole line?", 3]);
  // On another device with an older app.
  same((await practice()).status, 409);
  same((await practice({ figures: 1 })).body.entry, test.entry);
  ok(entries.at(-1)!.questions.filter((x) => x.figure).every(({ choices }) => choices!.length === 5));
  wait(60_000);
  await call("ann", "/finish", { entry: test.entry, answers: [] });
  const review = (await call("ann", `/review?entry=${test.entry}`)).body;
  same(drawnIn(review), drawnIn(test));

  const print = (body: object) => call("ann", "/prints", { subject: "math", level: "middle", ...body });
  same(drawnIn((await print({})).body), 0);
  const { body: drawn } = await print({ figures: 1 });
  ok(drawnIn(drawn) > 0);
  same((await call("ann", `/prints?id=${drawn.id}`)).status, 409);
  same(drawnIn((await call("ann", `/prints?id=${drawn.id}&figures=1`)).body), drawnIn(drawn));
});

Deno.test("spreads the drawings over a test", () => {
  for (let run = 0; run < 30; run++) {
    const plan = planTest(DRAWN_VERSIONS, new Set([1, 2, 3]), [], secureRandomInt, MATH)!;
    const places = plan.flatMap((x, i) => x?.makers.some(hasFigure) ? [i] : []);
    same(places.length, MOST_DRAWN);
    ok(places.every((x, i) => i === 0 || x - places[i - 1] > DRAWN_GAP), "two drawings are too close");
  }
});

Deno.test("starts no competition with drawings on an app that can't show them", async () => {
  const { access, call, contest, entries, join } = setUp({ subject: "math", minutes: 40 });
  access.hasDrawings = true;
  join();
  await call(null, "/make", {});
  const start = (body: object = {}) => call("ann", "/start", { contest: contest.id, ...body });
  const refused = await start();
  same(refused.status, 409);
  ok(/drawings.*Reload/.test(JSON.stringify(refused.body)));
  const inApp = await call("ann", "/start", { contest: contest.id }, "ios");
  same(inApp.status, 409);
  ok(/open it.*numblitz\.app/.test(JSON.stringify(inApp.body)));
  // The clock isn't running.
  same(entries.length, 0);
  same((await start({ figures: 1 })).status, 200);
});

Deno.test("shows the likely mistakes in any order", () => {
  const places = new Set<number>();
  for (let run = 0; run < 60; run++) {
    const problem = { ...question("$52$"), question: "Bo has $35$ cards and buys $17$. How many is that?" };
    const { choices, answer } = withChoices(problem, null, secureRandomInt, [[new Num(42n)]])!;
    places.add(choices!.filter((_, i) => i !== "ABCDE".indexOf(answer)).indexOf("$42$"));
  }
  places.delete(-1);
  same(places.size, 4);
});

Deno.test("stores the PDFs of a printed test for its owner only", async () => {
  const { call } = setUp();
  const { id } = (await call("ann", "/prints", { level: "middle" })).body;
  const get = async (user: string, file: string) => {
    const { status, body } = await call(user, `/prints?id=${id}&file=${file}`);
    return status === 200 ? body.pdf : status;
  };
  const put = async (user: string | null, files: unknown) =>
    (await call(user, "/prints/files", { id, files })).status;
  same([await get("ann", "test"), await get("ann", "other")], [null, 422]);
  same([await put(null, { test: "H4sIAA==" }), await put("bob", { test: "H4sIAA==" })], [401, 404]);
  for (const files of [{ other: "H4sIAA==" }, { test: "<html>" }, { test: 5 }, { test: "H4sI" + "A".repeat(500_000) }])
    same(await put("ann", files), 422);
  same(await get("ann", "test"), null);
  same(await put("ann", { test: "H4sIAA==", key: "H4sIBB==" }), 200);
  // The first one stays.
  same(await put("ann", { test: "H4sICC==", all: "H4sIDD==" }), 200);
  same([await get("ann", "test"), await get("ann", "key"), await get("ann", "all")], ["H4sIAA==", "H4sIBB==", "H4sIDD=="]);
  same(await get("bob", "test"), 404);
});

Deno.test("shares no question between a contest and a printed test", async () => {
  const { call, start, wait } = setUp();
  const questionsOf = (test: { questions: Question[] }) => test.questions.map(({ question }) => question);
  const print = async () => questionsOf((await call("bob", "/prints", { level: "middle" })).body);
  const before = await print();
  const contest = new Set(questionsOf((await start("ann")).body));
  ok(before.every((question) => !contest.has(question)));
  ok((await print()).every((question) => !contest.has(question)));
  // Its results are out, but students may still remember it.
  wait(20 * DAY);
  ok((await print()).every((question) => !contest.has(question)));
});

Deno.test("repeats what is better avoided rather than fail, but never what is secret", () => {
  const code = (i: number) => `@var x = rand(1, 4)\n@question {x} + ${1000 * i}\n@answer {x + ${1000 * i}}`;
  const versions = VERSIONS.map((x, i) => ({ ...x, makers: [maker(`few_${i}`, code(i))] }));
  const all = versions.flatMap((_, i) =>
    [1, 2, 3, 4].map((x) => ({ question: `$${x} + ${1000 * i}$`, choices: null }) as Question)
  );
  same(buildClear(versions, "middle", [], [], all).length, TEST_LENGTH);
  throws(() => buildClear(versions, "middle", [], all, []), /too few problems/);
});

Deno.test("shows others a first name and an initial", () => {
  for (const [name, shown] of [
    ["Maya Patel", "Maya P."],
    ["Mary Ann smith", "Mary S."],
    ["Leo", "Leo"],
  ]) same(publicName(name), shown);
});

Deno.test("refuses requests it can't read", async () => {
  const { call, start } = setUp();
  const { entry } = (await start("ann")).body;
  for (const answers of [undefined, "7", [7], Array(81).fill("$1$"), ["1".repeat(81)]])
    same((await call("ann", "/save", { entry, answers })).status, 422);
  same((await call("ann", "/review?entry=1&or=(id)")).status, 422);
  same((await call("ann", "/nothing")).status, 404);
});

Deno.test("opens contests only at the right time, to the right people", async () => {
  const early = setUp();
  early.wait(-1);
  same((await early.start("ann")).status, 403);
  const late = setUp();
  late.wait(37 * HOUR);
  same((await late.start("ann")).status, 403);

  // Whoever starts just in time still gets all the minutes.
  const last = setUp();
  last.wait(37 * HOUR - 1);
  const { entry } = (await last.start("ann")).body;
  last.wait(600_000);
  same((await last.start("ann")).body.entry, entry);
  await last.call("ann", "/finish", { entry, answers: rightAnswers(last.entries[0], 80) });
  same((await last.call("ann", `/review?entry=${entry}`)).body.score, 400);

  const hidden = setUp({ hidden: true, testers: ["ann"] });
  same((await hidden.start("ann")).status, 200);
  same((await hidden.start("bob")).status, 404);

  const members = setUp({ members_only: true });
  same((await members.start("ann")).status, 402);
  members.join();
  same((await members.start("ann")).status, 200);
});

Deno.test("members need no registration, only a parent's yes and a student", async () => {
  const { call, free, contest, parents, contest: { results_at } } = setUp({ members_only: true });
  await call(null, "/make", {});
  free.set("cat", results_at);
  for (const [path, body] of [
    ["/start", { contest: contest.id }],
    ["/practice", {}],
    ["/quizzes", { topics: [{ name: "times_5", count: 5 }] }],
  ] as const) {
    const { status, body: answer } = await call("cat", path, body);
    same([status, answer.detail], [403, "First we need a parent's permission, and the student's name and grade"]);
  }
  same((await call("cat", "/progress")).body, { member: false, needs_student: true });
  // Before the yes, a new account can't save a child's name and grade.
  parents.waiting.add("cat");
  same((await call("cat", "/student", { name: "Zoe", grade: 4 })).status, 403);
  parents.waiting.clear();
  same((await call("cat", "/student", { name: "Zoe", grade: 4 })).status, 200);
  same((await call("cat", "/parent")).body, { state: "none", email: null, waits: false });
  same((await call(null, "/parent")).status, 401);
  same((await call(null, "/parent/page?link=00000000-0000-4000-8000-000000000001")).status, 404);
});
