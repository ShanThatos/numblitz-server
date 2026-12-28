// Practice and quizzes of the harder topics are for members (the owner's wish, December 28, 2026).
//
// Which topics, and whether the lock is on at all, is in the database: see the migration
// `lock_topics_for_members` in numblitz-app.

/**
 * Only a browser sends its page's address. iPhone apps don't, and stay open until they can sell the
 * membership themselves (Apple's rule 3.1.1). Then this has to ask them for a membership too.
 */
const isWebsite = (request: Request) => request.headers.has("origin");

/** Whether to refuse this request. It asks who someone is only for a topic that is locked. */
export const isLockedFor = async (
  request: Request,
  topic: string,
  locked: () => Promise<Set<string>>,
  isMember: (request: Request) => Promise<boolean>,
) => isWebsite(request) && (await locked()).has(topic) && !(await isMember(request));
