/** The database hands over at most this many rows at a time, without saying that there are more. */
const PAGE = 1000;

/** The query needs an order that puts each row in one place, or a page can miss some. */
export const readPages = async <Row>(
  query: string,
  read: (query: string) => Promise<Row[]>,
): Promise<Row[]> => {
  const rows: Row[] = [];
  while (true) {
    const page = await read(`${query}&limit=${PAGE}&offset=${rows.length}`);
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
};
