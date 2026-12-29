// Slack already writes a Markdown version of copied messages as text/markdown; only its plain text is mrkdwn-free.
export function copyAsMarkdown(data: Pick<DataTransfer, 'getData' | 'setData'> | null): boolean {
  const markdown = data?.getData('text/markdown');
  if (!markdown) return false;
  data!.setData('text/plain', markdown);
  return true;
}
