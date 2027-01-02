import { effortOf, type Shortcut } from "./effort.ts";
import { ranksFor, type SearchableTrick } from "./search.ts";
import { isNamedAfter, type Methods, type Solution, type Solved, type Test, trySolve, withUnits } from "./steps.ts";

export interface Way {
  topic?: string;
  solutions: Solution[];
}
export interface ScoredWay extends Way {
  effort: number;
  rank: number;
  cost: number;
}

const LEAST_SPECIFIC = 3;
const PRICE_PER_RANK = 0.5;
const OWN_TOPIC_BONUS = 0.9;

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** Some topics read 8/12 as 2/3 and 17/6 as 2 5/6, and then explain another problem than the one asked. */
const changesFractions = (question: string, { steps }: Solution) => {
  const text = steps.flatMap(({ math }) => math).join(" ");
  return [...question.matchAll(/(?<!\d)\\d?frac\{(\d+)\}\{(\d+)\}/g)].some(([fraction, top, bottom]) => {
    const mixed = `${Math.floor(+top / +bottom)}\\frac{${+top % +bottom}}{${bottom}}`;
    return gcd(+top, +bottom) > 1 && !text.includes(fraction) || +top > +bottom && text.includes(mixed);
  });
};

const logError = (name: string, error: unknown) => console.error(`${name}: a search rule failed`, error);

export const createComparison = (
  methods: Map<string, Methods>,
  topics: SearchableTrick[],
  test: Test = "number sense",
) => {
  const waysOf = (
    problem: Solved,
    priceOf: (solution: Solution) => number | null,
    ownTopic?: string,
  ) => {
    const ranks = ranksFor(withUnits(problem), topics, logError);
    const ways = [...ranks].filter(([topic]) => topic !== ownTopic).flatMap(([topic, rank]): ScoredWay[] => {
      const its = methods.get(topic);
      const [solution] = trySolve(its, { ...problem, made: undefined }, test) ?? [];
      if (!solution || !its || !isNamedAfter(its, solution.name) || changesFractions(problem.question, solution)) {
        return [];
      }
      const effort = priceOf(solution);
      return effort === null
        ? []
        : [{ topic, rank, effort, cost: effort + rank * PRICE_PER_RANK, solutions: [solution] }];
    });
    return { ways, ownRank: ranks.get(ownTopic ?? "") ?? LEAST_SPECIFIC };
  };

  const shortcutPrices = new Map<string, number | null>();
  const shortcut: Shortcut = (question, answer) => {
    let price = shortcutPrices.get(question);
    if (price === undefined) {
      // Without a shortcut of its own, so that it stays one level deep.
      const { ways } = waysOf({ question, answer, units: "" }, ({ steps }) => effortOf(steps, question));
      price = ways.length ? Math.min(...ways.map(({ effort }) => effort)) : null;
      shortcutPrices.set(question, price);
    }
    return price;
  };

  const compare = (problem: Solved, own: Way): ScoredWay[] => {
    const priceOf = ({ steps }: Solution) => effortOf(steps, problem.question, shortcut);
    const efforts = own.solutions.map(priceOf).filter((effort) => effort !== null);
    if (!efforts.length || efforts.length < own.solutions.length) return [];
    const { ways, ownRank } = waysOf(problem, priceOf, own.topic);
    const effort = Math.min(...efforts);
    return [
      { ...own, rank: ownRank, effort, cost: effort + ownRank * PRICE_PER_RANK - (own.topic ? OWN_TOPIC_BONUS : 0) },
      ...ways.filter((way) => way.effort <= effort).sort((a, b) => a.cost - b.cost),
    ];
  };

  const easiest = (problem: Solved, own: Way): Way => {
    const [its, other] = compare(problem, own);
    return other && other.cost < its.cost ? { topic: other.topic, solutions: other.solutions } : own;
  };

  return { compare, easiest };
};
