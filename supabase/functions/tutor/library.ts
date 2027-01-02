export interface Page {
  name: string;
  title: string;
  category_name: string;
  inside?: string | null;
}

export interface Engine {
  find(text: string): Promise<{ problem: string | null; tricks: string[] }>;
  steps(trick: string, problem: string, answer: string): Promise<string | null>;
}

export interface Library {
  pages: Page[];
  engine: Engine;
  lesson(name: string): Promise<string | null>;
}

export interface Found {
  page: string;
  title: string;
  steps: string;
}

const MOST_LESSON = 5000;

interface Section {
  label?: string;
  useWhen?: string[];
  formula?: string[];
  letters?: string[];
  learn?: { title?: string; text?: string[]; math?: string[]; after?: string[] }[];
  problem?: string;
  steps?: { do?: string; math?: string[] }[];
  answer?: string;
  tip?: string;
}
export interface Lesson {
  idea?: string;
  sections?: Section[];
}

export const lessonText = ({ idea, sections = [] }: Lesson): string =>
  [
    idea,
    ...sections.flatMap((x) => [
      x.label && `## ${x.label}`,
      x.useWhen?.length && `Use it when: ${x.useWhen.join("; ")}`,
      ...(x.learn ?? []).map((y) =>
        [y.title, ...y.text ?? [], ...y.math ?? [], ...y.after ?? []].filter(Boolean).join(" ")
      ),
      x.formula?.length && `Formula: ${[...x.formula, ...x.letters ?? []].join(" ; ")}`,
      x.problem && `Example: ${x.problem}`,
      ...(x.steps ?? []).map((y, i) => `${i + 1}. ${[y.do, ...y.math ?? []].filter(Boolean).join(" ")}`),
      x.problem && x.answer && `Answer: ${x.answer}`,
      x.tip && `Tip: ${x.tip}`,
    ]),
  ].filter(Boolean).join("\n").slice(0, MOST_LESSON);

export const listOf = (pages: Page[]) =>
  pages.map(({ name, title, inside }) => `${name}: ${title}${inside ? ` (${inside})` : ""}`).join("\n");

export const askEngine = async ({ engine, pages }: Library, typed: string, answer: string): Promise<Found | null> => {
  if (!typed || !answer || typed.length > 160) return null;
  try {
    const { problem, tricks } = await engine.find(typed);
    if (!problem) return null;
    const names = tricks.slice(0, 3);
    const steps = await Promise.all(names.map((trick) => engine.steps(trick, problem, answer)));
    const at = steps.findIndex((x) => x);
    if (at < 0) return null;
    const title = pages.find(({ name }) => name === names[at])?.title ?? names[at];
    return { page: names[at], title, steps: steps[at]! };
  } catch (error) {
    console.error("the engine didn't answer", error);
    return null;
  }
};
