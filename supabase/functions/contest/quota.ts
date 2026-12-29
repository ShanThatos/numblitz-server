/**
 * How many emails we sent today and this month, as the mail service counts them. Its free plan stops at
 * 100 a day and 3,000 a month. The daily check reads this line in the logs, to say so in time.
 */
export const logQuota = ({ headers }: Response) => {
  const today = headers.get("x-resend-daily-quota") ?? "?";
  const month = headers.get("x-resend-monthly-quota") ?? "?";
  console.info(`emails sent: ${today} today, ${month} this month`);
};
