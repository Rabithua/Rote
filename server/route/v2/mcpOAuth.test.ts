import { beforeAll, describe, expect, it } from 'bun:test';
import { z } from 'zod';

let buildOAuthClientRegistrationResponse: typeof import('./mcpOAuth').buildOAuthClientRegistrationResponse;
let normalizeOptionalMetadataString: typeof import('./mcpOAuth').normalizeOptionalMetadataString;

beforeAll(async () => {
  process.env.POSTGRESQL_URL ||= 'postgres://test:test@127.0.0.1:5432/test';
  ({ buildOAuthClientRegistrationResponse, normalizeOptionalMetadataString } =
    await import('./mcpOAuth'));
});

const mcpOAuthClientInformationSchema = z.object({
  client_id: z.string(),
  client_id_issued_at: z.number().optional(),
  client_name: z.string().optional(),
  client_uri: z.string().url().optional(),
  logo_uri: z.string().url().optional(),
  redirect_uris: z.array(z.string().url()),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  token_endpoint_auth_method: z.string().optional(),
  scope: z.string().optional(),
});

describe('MCP OAuth dynamic client registration response', () => {
  const baseClient = {
    clientId: 'rote_mcp_test-client',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    clientName: 'Alma',
    redirectUris: ['http://127.0.0.1:8765/callback'],
    grantTypes: ['authorization_code', 'refresh_token'],
    responseTypes: ['code'],
    scopes: ['notes:read', 'notes:write'],
  };

  it('omits null client_uri and logo_uri so strict MCP SDK schemas accept the payload', () => {
    const response = buildOAuthClientRegistrationResponse({
      ...baseClient,
      clientUri: null,
      logoUri: null,
    });

    expect('client_uri' in response).toBe(false);
    expect('logo_uri' in response).toBe(false);
    expect(mcpOAuthClientInformationSchema.safeParse(response).success).toBe(true);
  });

  it('includes client_uri and logo_uri when present', () => {
    const response = buildOAuthClientRegistrationResponse({
      ...baseClient,
      clientUri: 'https://alma.example.com',
      logoUri: 'https://alma.example.com/logo.png',
    });

    expect(response.client_uri).toBe('https://alma.example.com');
    expect(response.logo_uri).toBe('https://alma.example.com/logo.png');
    expect(mcpOAuthClientInformationSchema.safeParse(response).success).toBe(true);
  });

  it('normalizes missing, null, and blank optional metadata strings to null', () => {
    expect(normalizeOptionalMetadataString(undefined)).toBeNull();
    expect(normalizeOptionalMetadataString(null)).toBeNull();
    expect(normalizeOptionalMetadataString('')).toBeNull();
    expect(normalizeOptionalMetadataString('   ')).toBeNull();
    expect(normalizeOptionalMetadataString(' https://alma.example.com/logo.png ')).toBe(
      'https://alma.example.com/logo.png'
    );
  });
});
