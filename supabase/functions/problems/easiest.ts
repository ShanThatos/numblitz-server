import { effortOf, type Shortcut } from "./effort.ts";
import { ranksFor, type SearchableTrick } from "./search.ts";
import { type Methods, type Solution, type Solved, type Test, trySolve, withUnits } from "./steps.ts";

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
const OWN_TOPIC_BONUS = 1;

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
      if (!solution || solution.name !== its?.title) return [];
      const effort = priceOf(solution);
      return effort === null ? [] : [{ topic, rank, effort, cost: effort + rank, solutions: [solution] }];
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
      { ...own, rank: ownRank, effort, cost: effort + ownRank - OWN_TOPIC_BONUS },
      ...ways.sort((a, b) => a.cost - b.cost),
    ];
  };

  const easiest = (problem: Solved, own: Way): Way => {
    const [its, other] = compare(problem, own);
    return other && other.cost < its.cost ? { topic: other.topic, solutions: other.solutions } : own;
  };

  return { compare, easiest };
};
