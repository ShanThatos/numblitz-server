/** Runs `attempt` until it works, waiting between tries, and fails with the last error. */
export const retry = async <T>(attempt: () => Promise<T>, waits = [250, 1000]): Promise<T> => {
  for (const wait of waits) {
    try {
      return await attempt();
    } catch (error) {
      console.warn("trying again", error);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  return attempt();
};
