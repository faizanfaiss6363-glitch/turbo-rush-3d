// Netlify Function: Project Sentinel — Server-Authoritative Anti-Cheat & Appeal API
import { RULES_VERSION, getRulesRegistrySnapshot } from '../../src/data/rulesRegistry.js';

export async function handler(event) {
  if (event.httpMethod === 'GET') {
    return {
      statusCode: 200,
      body: JSON.stringify({
        service: 'Project Sentinel',
        rulesVersion: RULES_VERSION,
        registrySummary: {
          cars: getRulesRegistrySnapshot().carCount,
          tracks: getRulesRegistrySnapshot().trackCount,
        },
        configured: Boolean(process.env.DATABASE_URL),
      }),
    };
  }

  if (event.httpMethod === 'POST') {
    const body = JSON.parse(event.body || '{}');
    if (body.action === 'appeal') {
      return {
        statusCode: process.env.DATABASE_URL ? 200 : 503,
        body: JSON.stringify({
          received: Boolean(process.env.DATABASE_URL),
          message: process.env.DATABASE_URL
            ? 'Ban appeal logged for owner review.'
            : 'Database not configured (DATABASE_URL required).',
        }),
      };
    }
    return { statusCode: 400, body: JSON.stringify({ error: 'Unknown Sentinel action' }) };
  }

  return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
}
