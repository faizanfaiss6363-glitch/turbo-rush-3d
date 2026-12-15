// Netlify Function: Online Racing Matchmaking (2-5 Human Players + Bot Grid Fill)

export async function handler(event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  if (!process.env.DATABASE_URL) {
    return {
      statusCode: 503,
      body: JSON.stringify({
        configured: false,
        error: 'Online multiplayer backend requires DATABASE_URL and WebSocket/Realtime relay (see SETUP_BACKEND.md). Local bots are not faked as human players.',
      }),
    };
  }

  return {
    statusCode: 200,
    body: JSON.stringify({
      configured: true,
      maxGridSize: 5,
      minHumans: 2,
      botFillEnabled: true,
      solidCollisions: true,
    }),
  };
}
