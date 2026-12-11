export async function changeMembership(
  userId: string,
  join: boolean,
  read: () => Promise<unknown>,
  save: (users: string[]) => Promise<void>,
  isActive: () => boolean,
): Promise<void> {
  const users = await read();
  if (!isActive()) return;
  if (!Array.isArray(users) || !users.every((id) => typeof id === 'string' && /^[UW][A-Z0-9]+$/.test(id))) {
    throw new Error('Could not load the complete member list.');
  }
  if (users.includes(userId) === join) return;
  const updated = join ? [...users, userId] : users.filter((id) => id !== userId);
  if (!updated.length) throw new Error('Slack does not allow leaving the last member out of a user group.');
  await save(updated);
}
