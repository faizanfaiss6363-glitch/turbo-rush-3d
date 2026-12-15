// Netlify Function: Authenticated Friends & Race Invite API
// Enforces actor identity via Authorization: Bearer <sessionToken>. Never exposes email addresses.

export async function handler(event) {
  const configured = Boolean(process.env.DATABASE_URL && process.env.JWT_SECRET);

  if (!configured) {
    return {
      statusCode: 503,
      body: JSON.stringify({
        configured: false,
        error: 'Friends & live race invites require DATABASE_URL and JWT_SECRET (see SETUP_BACKEND.md).',
      }),
    };
  }

  const authHeader = event.headers?.authorization || event.headers?.Authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return {
      statusCode: 401,
      body: JSON.stringify({ error: 'Authentication required. One player cannot act as another player.' }),
    };
  }

  try {
    const body = event.httpMethod === 'GET' ? (event.queryStringParameters || {}) : JSON.parse(event.body || '{}');
    const action = body.action || 'list';

    // Validate username format for search / requests (never email)
    if (action === 'search' || action === 'send_friend_request') {
      const targetName = String(body.targetUsername || '').trim();
      if (!/^[a-zA-Z0-9_-]{3,24}$/.test(targetName)) {
        return {
          statusCode: 400,
          body: JSON.stringify({ error: 'Enter a valid 3-24 character in-game username (never an email).' }),
        };
      }
    }

    // With Postgres driver (pg / @neondatabase/serverless):
    // - Verify JWT token -> extract authenticated actorPlayerId (never trust client-sent fromPlayerId)
    // - Project ONLY { id, display_name, country, presence_status } (never email)
    // - Reject race invites if target presence_status is 'offline' or 'in_race'
    // - Expire race invites past expires_at (60s TTL)
    return {
      statusCode: 501,
      body: JSON.stringify({
        configured: true,
        action,
        error: 'Attach Postgres driver (pg / @neondatabase/serverless) + JWT verification in netlify/functions/friends.js.',
      }),
    };
  } catch (err) {
    return { statusCode: 400, body: JSON.stringify({ error: err.message }) };
  }
}
