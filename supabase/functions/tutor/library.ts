// What NumBlitz itself teaches, for the tutor's private plan. A problem can rest on several topics, with
// a calculation in the middle that has a trick of its own. The model that solves a problem names those
// pieces. Here each one gets the words of its topic page, and the engine's own steps with its numbers.
// Then the plan is made from them, so that the tutor teaches what the pages teach.
//
// Only the pieces of this problem reach the model, never the whole library, and only what the website
// shows anyway: pages, and steps as they stand on a results page. The code of a trick stays in `problems`.

import type { Model } from "./model.ts";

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

/** A topic or trick that a problem needs, at the start or in the middle. */
export interface Block {
  /** Its page. */
  page: string;
  title: string;
  /** The calculation in this problem that it does, if it does one. */
  problem?: string;
  /** The engine's steps for that, with the problem's own numbers. */
  steps?: string;
  /** Where this problem needs it. */
  use?: string;
}

const MOST_BLOCKS = 4;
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

/** For the model that solves: every page in a line. */
export const listOf = (pages: Page[]) =>
  pages.map(({ name, title, inside }) => `${name}: ${title}${inside ? ` (${inside})` : ""}`).join("\n");

/** The first trick whose steps lead to this answer. Null too when the engine can't be asked, because it only helps. */
export const askEngine = async ({ engine, pages }: Library, typed: string, answer: string): Promise<Block | null> => {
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
    return { page: names[at], title, problem, steps: steps[at]! };
  } catch (error) {
    console.error("the engine didn't answer", error);
    return null;
  }
};

/** What the solver found that the problem needs. */
export interface Needs {
  /** Names of pages. */
  topics: string[];
  /** Such as "726 x 16 = 11616". */
  calculations: string[];
}

/** For a problem that no single trick does. */
export const gather = async (library: Library, { topics, calculations }: Needs): Promise<Block[]> => {
  const inside = await Promise.all(
    calculations.slice(0, MOST_BLOCKS).map((line) => {
      const [, typed, answer] = /^(.+)=([^=]+)$/.exec(line) ?? [];
      return askEngine(library, typed?.trim() ?? "", answer?.trim() ?? "");
    }),
  );
  const blocks: Block[] = [];
  for (const name of topics) {
    const page = library.pages.find((x) => x.name === name);
    if (page && !blocks.some((x) => x.page === name)) blocks.push({ page: name, title: page.title });
  }
  for (const block of inside)
    if (block && !blocks.some((x) => x.problem === block.problem)) {
      const same = blocks.find((x) => x.page === block.page && !x.problem);
      if (same) Object.assign(same, block);
      else blocks.push(block);
    }
  return blocks.slice(0, MOST_BLOCKS);
};

/** Where one trick does the whole problem, its steps are the plan. That needs no model, so nothing can go wrong. */
export const planOf = (block: Block): Plan => ({
  topic: block.title,
  meaning: "",
  // The student learns the trick by doing its steps.
  routine: "",
  challenge: "Doing each step of the trick, in its order",
  opening: "",
  // Only the first way, because the plan has one.
  plan: (block.steps ?? "").split(/\nOr: /)[0].split("\n").map((step) => `ASK: ${step}`),
  blocks: [{ ...block, use: "the whole problem" }],
});

export interface Plan {
  topic: string;
  meaning: string;
  routine: string;
  challenge: string;
  opening: string;
  plan: string[];
  blocks: Block[];
}

/** With the fields of the solver's own plan, which `fields` describes. */
const schemaOf = (fields: object) => ({
  type: "object",
  properties: {
    uses: {
      type: "array",
      description: "One for each block, in the order given",
      items: {
        type: "object",
        properties: {
          is_needed: {
            type: "boolean",
            description: "False if the problem doesn't need it, if it is only related, or if another way is clearly easier here",
          },
          where: { type: "string", description: 'Where, in a few words, such as "the last step, to get the area"' },
        },
        required: ["is_needed", "where"],
      },
    },
    ...fields,
  },
  required: ["uses", ...Object.keys(fields)],
});

const INSTRUCTIONS = `You plan how a tutor guides a student through a competition math problem that is solved already.
NumBlitz, the website that the tutor belongs to, has pages that teach topics and tricks. You get those that this
problem seems to need, as building blocks, some with worked steps for the problem's own numbers.
Build the plan from the blocks. Where a block fits, the student does that part the way its page does, in the order
of its steps, and with its words, not in another way that you know. A block can be the whole problem or one step in
the middle. Join the blocks with the steps between them. Leave out blocks that don't fit.
A trick can't be guessed from nothing, so for one the opening is its first small step with the problem's own
numbers, or what to notice about them. Such as, for a trick that multiplies one digit at a time from the right,
how much the last digit times the other number is. There, arithmetic is a good question. It doesn't ask how to
split a number if the trick doesn't.`;

/** The solver's plan again, now from what NumBlitz teaches. Null if there is nothing to build with. */
export const planFrom = async (
  model: Model,
  library: Library,
  solved: { problem: string; answer: string; solution: string; level: number; plan: string[] },
  blocks: Block[],
  fields: object,
  timeoutMs: number,
): Promise<Plan | null> => {
  if (!blocks.length) return null;
  try {
    const lessons = await Promise.all(blocks.map(({ page }) => library.lesson(page).catch(() => null)));
    const given = (await model({
      instructions: INSTRUCTIONS,
      text: [
        `THE PROBLEM\n${solved.problem}\nAnswer: ${solved.answer}\nLevel of the student: ${solved.level}`,
        `A SOLUTION\n${solved.solution}`,
        solved.plan.length && `A PLAN BY SOMEONE WHO DIDN'T KNOW THE PAGES\n${solved.plan.join("\n")}`,
        ...blocks.map(({ title, problem, steps }, i) =>
          [
            `BLOCK ${i + 1}: ${title}`,
            lessons[i] && `What its page teaches:\n${lessons[i]}`,
            steps && `Its steps for ${problem}, which are checked:\n${steps}`,
          ].filter(Boolean).join("\n")
        ),
      ].filter(Boolean).join("\n\n"),
      schema: schemaOf(fields),
      effort: "low",
      timeoutMs,
    }) ?? {}) as Record<string, unknown>;
    const text = (name: string) => typeof given[name] === "string" ? (given[name] as string).trim() : "";
    const uses = Array.isArray(given.uses) ? given.uses : [];
    const used = blocks.flatMap((block, i) => {
      const { is_needed, where } = (uses[i] ?? {}) as Record<string, unknown>;
      return is_needed === true ? [{ ...block, ...(typeof where === "string" && where && { use: where }) }] : [];
    });
    const plan = Array.isArray(given.plan) ? given.plan.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
    if (!used.length || !plan.length) return null;
    return {
      topic: text("topic"),
      meaning: text("meaning"),
      routine: text("routine"),
      challenge: text("challenge"),
      opening: text("opening"),
      plan,
      blocks: used,
    };
  } catch (error) {
    // The solver's own plan is still there.
    console.error("the plan wasn't made from the pages", error);
    return null;
  }
};

/** For the tutor's notes. */
export const aboutBlocks = (blocks: Block[]) =>
  blocks.map(({ page, title, use, problem, steps }) =>
    [`- ${title} (page ${page})${use ? `: ${use}` : ""}`, steps && `  ${problem}:\n  ${steps.replaceAll("\n", "\n  ")}`]
      .filter(Boolean).join("\n")
  ).join("\n");

