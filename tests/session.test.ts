import { describe, expect, it } from 'bun:test';
import { signSessionToken, verifySessionToken } from '../src/lib/session';

describe('JWT Session Management', () => {
  it('signs and verifies a valid session token', async () => {
    const token = await signSessionToken({
      userId: '12345',
      username: 'arc_tester',
      roles: ['role-operator'],
      isOperator: true,
    });

    const verified = await verifySessionToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.userId).toBe('12345');
    expect(verified?.username).toBe('arc_tester');
    expect(verified?.isOperator).toBe(true);
  });

  it('rejects tampered or malformed tokens', async () => {
    expect(await verifySessionToken('not-a-jwt')).toBeNull();
    const token = await signSessionToken({
      userId: '12345',
      username: 'arc_tester',
      roles: [],
      isOperator: false,
    });
    expect(await verifySessionToken(`${token}tampered`)).toBeNull();
  });
});
