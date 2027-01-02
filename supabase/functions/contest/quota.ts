/** The daily check reads this line in the logs. */
export const logQuota = ({ headers }: Response) => {
  const today = headers.get("x-resend-daily-quota") ?? "?";
  const month = headers.get("x-resend-monthly-quota") ?? "?";
  console.info(`emails sent: ${today} today, ${month} this month`);
};
