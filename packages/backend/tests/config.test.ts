import { afterEach, describe, expect, it } from 'bun:test';
import { getConfig } from '../src/lib/config';

describe('Stage config validation', () => {
  const originalStage = process.env.STAGE;
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (originalStage === undefined) delete process.env.STAGE;
    else process.env.STAGE = originalStage;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  });

  it('rejects unknown stage values at startup', () => {
    process.env.STAGE = 'production';
    expect(() => getConfig()).toThrow(/Unsupported STAGE "production".*supported stages: prod/);
  });

  it('accepts prod and unset stage values', () => {
    process.env.STAGE = 'prod';
    expect(getConfig().isProd).toBe(true);
    delete process.env.STAGE;
    process.env.NODE_ENV = 'test';
    expect(getConfig().isProd).toBe(false);
  });
});
