import type { SessionUser } from '@arc-team-manager/shared';

export function discordAvatarUrl(
  user: Pick<SessionUser, 'userId' | 'avatar'>,
  size = 64,
): string {
  if (user.avatar) {
    const extension = user.avatar.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${user.userId}/${user.avatar}.${extension}?size=${size}`;
  }

  // Mirror Discord's default avatar selection for users without a custom avatar.
  let index = 0;
  try {
    index = Number((BigInt(user.userId) >> 22n) % 6n);
  } catch {
    index = 0;
  }
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}
