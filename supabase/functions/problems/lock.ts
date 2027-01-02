/**
 * Only a browser sends its page's address. iPhone apps don't, and stay open until they can sell the
 * membership themselves (Apple's rule 3.1.1). Then this has to ask them for a membership too.
 */
const isWebsite = (request: Request) => request.headers.has("origin");

export const isLockedFor = async (
  request: Request,
  topic: string,
  locked: () => Promise<Set<string>>,
  isMember: (request: Request) => Promise<boolean>,
) => isWebsite(request) && (await locked()).has(topic) && !(await isMember(request));
