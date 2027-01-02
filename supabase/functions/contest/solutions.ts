import { createComparison, type ScoredWay, type Way } from "../problems/easiest.ts";
import type { SearchableTrick } from "../problems/search.ts";
import type { Methods, Solution } from "../problems/steps.ts";
import type { Level, Question } from "./build.ts";
import { asWritten, solutionsFor } from "./plain.ts";

export interface SolvingTopic extends SearchableTrick {
  isMental: boolean;
  isElementary: boolean;
}

export interface TestSolutions {
  tricks: string[];
  solutions: (Solution[] | null)[];
}

interface Test {
  questions: Question[];
  subject: string;
  level: Level;
}

const comparisonFor = (
  methods: Map<string, Methods>,
  topics: SolvingTopic[],
  { subject, level }: Omit<Test, "questions">,
) => {
  const isMath = subject === "math";
  const suited = topics.filter(({ isMental, isElementary }) =>
    !(isMath && isMental) && (level !== "elementary" || isElementary)
  );
  return createComparison(methods, suited, isMath ? "general math" : "number sense");
};

const ownWay = (methods: Map<string, Methods>, question: Question): Way | null => {
  const solutions = solutionsFor(methods, question);
  return solutions && { ...(methods.get(question.name)?.title && { topic: question.name }), solutions };
};

const isEstimate = ({ exact }: Question) => exact !== undefined;

export const compareWays = (
  methods: Map<string, Methods>,
  topics: SolvingTopic[],
  { questions, ...test }: Test,
): ScoredWay[][] => {
  const { compare } = comparisonFor(methods, topics, test);
  return questions.map((question) => {
    const own = ownWay(methods, question);
    return own && !isEstimate(question) ? compare(asWritten(question), own) : [];
  });
};

export const solveTest = (
  methods: Map<string, Methods>,
  topics: SolvingTopic[],
  { questions, ...test }: Test,
): TestSolutions => {
  const { easiest } = comparisonFor(methods, topics, test);
  const ways = questions.map((question) => {
    const own = ownWay(methods, question);
    if (!own || isEstimate(question)) return own;
    try {
      return easiest(asWritten(question), own);
    } catch (error) {
      console.error(`can't compare the ways to solve ${question.question}`, error);
      return own;
    }
  });
  return {
    tricks: ways.map((way, i) => way?.topic ?? questions[i].name),
    solutions: ways.map((way) => way?.solutions ?? null),
  };
};
