import { effortOf } from "../functions/problems/effort.ts";
import { ok, strictEqual as same } from "node:assert/strict";

const effort = (question: string, ...lines: string[]) =>
  effortOf(lines.map((line) => ({ do: "", math: [`$${line}$`] })), `$${question}$`) ?? NaN;

type Way = string[];
const OVER_90: Way = ["90 \\times 15 = 1350", "2 \\times 15 = 30", "1350 + 30 = 1380"];
const MIDPOINT: Way = [
  "47 + 53 = 100",
  "100 \\div 2 = 50",
  "53 - 50 = 3",
  "50^2 = 2500",
  "3^2 = 9",
  "2500 - 9 = 2491",
];

const EASIER: [name: string, question: string, easier: Way, harder: Way][] = [
  ["double and halve", "35 \\times 16", ["70 \\times 8 = 560"], ["35 \\times 16 = 560"]],
  ["just below 100", "97 \\times 96", ["100 - 97 = 3", "100 - 96 = 4", "3 \\times 4 = 12", "97 - 4 = 93"], [
    "97 \\times 96 = 9312",
  ]],
  ["a square ending in 5", "75^2", ["7 \\times 8 = 56"], ["75^2 = 5625"]],
  ["times 25", "36 \\times 25", ["36 \\div 4 = 9", "9 \\times 100 = 900"], ["36 \\times 25 = 900"]],
  ["a common factor", "17 \\times 15 + 23 \\times 15", ["17 + 23 = 40", "40 \\times 15 = 600"], [
    "17 \\times 15 + 23 \\times 15 = 600",
  ]],
  ["5 × 5/8 on paper", "5 \\times \\frac{5}{8}", ["5 \\times 5 = 25", "\\frac{25}{8} = 3\\frac{1}{8}"], [
    "8 - 5 = 3",
    "3^2 = 9",
    "\\frac{9}{8} = 1\\frac{1}{8}",
    "5 - 3 = 2",
    "2 + 1\\frac{1}{8} = 3\\frac{1}{8}",
  ]],
  ["23 × 23/25 with the trick", "23 \\times \\frac{23}{25}", [
    "25 - 23 = 2",
    "2^2 = 4",
    "23 - 2 = 21",
    "21 + \\frac{4}{25} = 21\\frac{4}{25}",
  ], ["28 \\times 23 = 644", "\\frac{644}{25} = 25\\frac{19}{25}"]],
  ["a known fact", "12 \\times 11", ["12 \\times 11 = 132"], [
    "12 \\div 2 = 6",
    "11 \\times 2 = 22",
    "22 \\times 6 = 132",
  ]],
  ["round numbers", "30 \\times 40", ["30 \\times 40 = 1200"], ["30 \\div 2 = 15", "15 \\times 80 = 1200"]],
  ["a short product", "50 \\times 4", ["50 \\times 4 = 200"], [
    "200 \\div 4 = 50",
    "50 \\times 100 = 5000",
    "5000 \\div 25 = 200",
  ]],
  ["75% of 8", "75 \\times 8", ["8 \\div 4 = 2", "2 \\times 3 = 6"], ["8 \\times 75 = 600", "600 \\div 100 = 6"]],
  ["1524 + 688 rounded", "1524 + 688", ["700 - 688 = 12", "1524 + 700 = 2224", "2224 - 12 = 2212"], [
    "1524 + 688 = 2212",
  ]],
  ["1524 + 613 in columns", "1524 + 613", ["1524 + 613 = 2137"], [
    "613 - 600 = 13",
    "1524 + 600 = 2124",
    "2124 + 13 = 2137",
  ]],
  ["times 50", "84 \\times 50", ["84 \\div 2 = 42", "42 \\times 100 = 4200"], ["84 \\times 50 = 4200"]],
  ["92 × 15 as 90 × 15 + 30, not in columns", "92 \\times 15", OVER_90, ["92 \\times 15 = 1380"]],
  ["92 × 15 by half, not as 90 × 15 + 30", "92 \\times 15", [
    "92 \\div 2 = 46",
    "46 \\times 3 = 138",
    "138 \\times 10 = 1380",
  ], OVER_90],
  ["47 × 53 as 50² - 3²", "47 \\times 53", MIDPOINT, ["47 \\times 53 = 2491"]],
  ["47 × 53, not with FOIL", "47 \\times 53", MIDPOINT, [
    "7 \\times 3 = 21",
    "4 \\times 3 + 7 \\times 5 = 47",
    "47 + 2 = 49",
    "4 \\times 5 = 20",
    "20 + 4 = 24",
  ]],
  ["35 × 16, not with FOIL", "35 \\times 16", ["35 \\times 2 = 70", "16 \\div 2 = 8", "70 \\times 8 = 560"], [
    "5 \\times 6 = 30",
    "3 \\times 6 + 5 \\times 1 = 23",
    "23 + 3 = 26",
    "3 \\times 1 = 3",
    "3 + 2 = 5",
  ]],
  ["104 × 86 from 100", "104 \\times 86", [
    "100 - 86 = 14$ $104 - 100 = 4",
    "14 \\times 4 = 56$ $100 - 56 = 44$ $99 - 14 + 4 = 89",
  ], ["104 \\times 86 = 8944"]],
  ["199 × 201 as 200² - 1²", "199 \\times 201", [
    "199 + 201 = 400",
    "400 \\div 2 = 200",
    "200^2 = 40000",
    "40000 - 1 = 39999",
  ], ["201 \\times 2 = 402", "201 \\times 200 = 40200", "40200 - 201 = 39999"]],
  ["21 × 429 with 1001", "21 \\times 429", ["429 \\times 7 = 3003", "3 \\times 3 = 9", "9 \\times 1001 = 9009"], [
    "9 \\times 21 = 189",
    "2 \\times 21 + 18 = 60",
    "4 \\times 21 + 6 = 90",
  ]],
  [
    "13 × 21 digit by digit, not with FOIL",
    "13 \\times 21",
    ["3 \\times 21 = 63", "1 \\times 21 + 6 = 27"],
    ["3 \\times 1 = 3", "1 \\times 1 = 1$ $3 \\times 2 = 6$ $1 + 6 = 7", "1 \\times 2 = 2"],
  ],
  [
    "33 × 24 as 11 × 72, not with FOIL",
    "33 \\times 24",
    ["33 \\div 3 = 11$ $24 \\times 3 = 72", "72 \\times 11 = 792"],
    [
      "3 \\times 4 = 12",
      "3 \\times 4 = 12$ $3 \\times 2 = 6$ $12 + 6 + \\boxed{1} = 19",
      "3 \\times 2 = 6$ $6 + \\boxed{1} = 7",
    ],
  ],
  ["70 × 25 directly", "70 \\times 25", ["7 \\times 25 = 175"], ["70 \\div 4 = 17\\text{ R}2", "2 \\times 25 = 50"]],
];

Deno.test("the easier way has the lower price", () => {
  for (const [name, question, easier, harder] of EASIER) {
    const [low, high] = [effort(question, ...easier), effort(question, ...harder)];
    ok(low < high, `${name}: ${low} and ${high}`);
  }
});

Deno.test("times table facts from 6 to 12 and everything memorized cost the same", () => {
  const priceOf = (line: string) => effort(line.split(" = ")[0], line);
  const fact = priceOf("7 \\times 7 = 49");
  const facts = ["7 \\times 8 = 56", "9 \\times 6 = 54", "12 \\times 11 = 132"];
  const memorized = ["25^2 = 625", "26^2 = 676", "27^2 = 729", "36^2 = 1296", "3 \\times 37 = 111", "\\sqrt{729} = 27"];
  for (const line of [...facts, ...memorized]) same(priceOf(line), fact, line);
  for (const line of ["28^2 = 784", "29^2 = 841", "3 \\times 74 = 222"]) ok(priceOf(line) > fact, line);
});

Deno.test("a way that can't be read has no price", () => {
  same(effortOf([{ do: "", math: ["$2x = 8$"] }], "$2x = 8$"), null);
  same(effortOf([{ do: "Memorize this one.", math: [] }], "$2^5$"), null);
});
