import { afterEach, describe, expect, it } from 'bun:test';
import { GetParameterCommand } from '@aws-sdk/client-ssm';
import { generateTeamKey, generateToken } from '../src/lib/crypto';
import {
  loadSecretsFromSsm,
  resetSsmSecretsCache,
  SECRET_PARAMETER_MAPPINGS,
  SSM_PUBLIC_APP_URL_PARAM_ENV,
  type SsmClientLike,
} from '../src/lib/secrets';

afterEach(() => {
  resetSsmSecretsCache();
});

function fakeSsmClient(values: Record<string, string>) {
  const requested: string[] = [];
  const client: SsmClientLike = {
    async send(command: GetParameterCommand) {
      const name = command.input.Name!;
      requested.push(name);
      return { Parameter: { Value: values[name] } };
    },
  };
  return { client, requested };
}

function testEnv(prefix = '/test/params'): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'production',
    STAGE: 'prod',
    [SSM_PUBLIC_APP_URL_PARAM_ENV]: `${prefix}/public-app-url`,
  };
  for (const mapping of SECRET_PARAMETER_MAPPINGS) {
    env[mapping.parameterEnvVar] = `${prefix}/${mapping.envVar.toLowerCase()}`;
  }
  return env;
}

function valuesForEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const values: Record<string, string> = {
    [env[SSM_PUBLIC_APP_URL_PARAM_ENV]!]: 'https://teams.example.org/',
  };
  for (const mapping of SECRET_PARAMETER_MAPPINGS) {
    values[env[mapping.parameterEnvVar]!] = `value-for-${mapping.envVar}`;
  }
  return values;
}

describe('SSM runtime secrets', () => {
  it('loads from the parameter names supplied in env and caches values', async () => {
    const env = testEnv();
    const { client, requested } = fakeSsmClient(valuesForEnv(env));

    await loadSecretsFromSsm({ client, env });
    expect(requested).toHaveLength(SECRET_PARAMETER_MAPPINGS.length + 1);
    for (const mapping of SECRET_PARAMETER_MAPPINGS) {
      expect(env[mapping.envVar]).toBe(`value-for-${mapping.envVar}`);
    }
    expect(env.PUBLIC_APP_URL).toBe('https://teams.example.org');
    expect(env.DISCORD_REDIRECT_URI).toBe(
      'https://teams.example.org/api/auth/discord/callback',
    );

    await loadSecretsFromSsm({ client, env });
    expect(requested).toHaveLength(SECRET_PARAMETER_MAPPINGS.length + 1);
  });

  it('fails fast in production when a parameter name env var is missing', async () => {
    const env = testEnv();
    delete env.SSM_JWT_SECRET_PARAM;
    const { client } = fakeSsmClient({});

    await expect(loadSecretsFromSsm({ client, env })).rejects.toThrow(
      /SSM_JWT_SECRET_PARAM/,
    );
  });

  it('allows an optional SSM parameter to be absent without failing startup', async () => {
    const env = testEnv();
    const values = valuesForEnv(env);
    const missingParamName = env.SSM_DISCORD_AUDIT_CHANNEL_ID_PARAM!;
    const client: SsmClientLike = {
      async send(command: GetParameterCommand) {
        const name = command.input.Name!;
        if (name === missingParamName) {
          const err = new Error('Parameter not found') as Error & { name: string };
          err.name = 'ParameterNotFound';
          throw err;
        }
        return { Parameter: { Value: values[name] } };
      },
    };

    await loadSecretsFromSsm({ client, env });
    expect(env.DISCORD_AUDIT_CHANNEL_ID).toBeUndefined();
    expect(env.DISCORD_BOT_TOKEN).toBe('value-for-DISCORD_BOT_TOKEN');
  });
});

describe('URL-safe identifiers', () => {
  it('never generates dots in team keys or transfer tokens', () => {
    for (let i = 0; i < 100; i += 1) {
      expect(generateTeamKey()).not.toContain('.');
      expect(generateToken()).not.toContain('.');
    }
  });
});
