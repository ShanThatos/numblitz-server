// What NumBlitz itself teaches, for the tutor: the words of its topic pages, and the solution engine's own
// steps for a calculation. The model asks for what it needs (see talk.ts), and gets only what the website
// shows anyway. The code of a trick stays in `problems`.

export interface Page {
  name: string;
  title: string;
  category_name: string;
  /** What a concept has inside, in a few words. */
  inside?: string | null;
}

/** NumBlitz's engine: the tricks for a problem, and its steps for a problem with this answer. */
export interface Engine {
  find(text: string): Promise<{ problem: string | null; tricks: string[] }>;
  steps(trick: string, problem: string, answer: string): Promise<string | null>;
}

export interface Library {
  pages: Page[];
  engine: Engine;
  /** What a page teaches, as plain text. */
  lesson(name: string): Promise<string | null>;
}

/** A trick that does a calculation, with the engine's steps for its numbers. */
export interface Found {
  /** Its page. */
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

/** Without the further examples and the reasons, which only make it longer. */
export const lessonText = ({ idea, sections = [] }: Lesson): string =>
  [
    idea,
    ...sections.flatMap((x) => [
      x.label && `## ${x.label}`,
      x.useWhen?.length && `Use it when: ${x.useWhen.join("; ")}`,
      ...(x.learn ?? []).map((y) => [y.title, ...y.text ?? [], ...y.math ?? [], ...y.after ?? []].filter(Boolean).join(" ")),
      x.formula?.length && `Formula: ${[...x.formula, ...x.letters ?? []].join(" ; ")}`,
      x.problem && `Example: ${x.problem}`,
      ...(x.steps ?? []).map((y, i) => `${i + 1}. ${[y.do, ...y.math ?? []].filter(Boolean).join(" ")}`),
      x.problem && x.answer && `Answer: ${x.answer}`,
      x.tip && `Tip: ${x.tip}`,
    ]),
  ].filter(Boolean).join("\n").slice(0, MOST_LESSON);

/** Every page in a line. */
export const listOf = (pages: Page[]) =>
  pages.map(({ name, title, inside }) => `${name}: ${title}${inside ? ` (${inside})` : ""}`).join("\n");

/** The first trick whose steps lead to this answer. Null too when the engine can't be asked, because it only helps. */
export const askEngine = async ({ engine, pages }: Library, typed: string, answer: string): Promise<Found | null> => {
  if (!typed || !answer || typed.length > 160) return null;
  try {
    const { problem, tricks } = await engine.find(typed);
    if (!problem) return null;
    // The best trick comes first.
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
