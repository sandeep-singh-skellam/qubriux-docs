/**
 * Cloudflare Pages middleware: protects the whole site with HTTP Basic Auth.
 *
 * Set these in Cloudflare dashboard → Workers & Pages → <project> → Settings →
 * Variables and Secrets (as encrypted secrets, for Production and Preview):
 *   BASIC_AUTH_USER      e.g. "qubriux"
 *   BASIC_AUTH_PASSWORD  a strong password
 *
 * If either is missing, the site refuses all requests (fails closed).
 */

const REALM = 'Qubriux Docs';

function unauthorized(message = 'Authentication required') {
  return new Response(message, {
    status: 401,
    headers: {
      'WWW-Authenticate': `Basic realm="${REALM}", charset="UTF-8"`,
      'Cache-Control': 'no-store',
    },
  });
}

// Constant-time string comparison to avoid timing attacks.
async function safeEqual(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const va = new Uint8Array(ha);
  const vb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i];
  return diff === 0;
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const expectedUser = env.BASIC_AUTH_USER;
  const expectedPass = env.BASIC_AUTH_PASSWORD;

  if (!expectedUser || !expectedPass) {
    return new Response('Site is locked: authentication is not configured.', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const header = request.headers.get('Authorization') || '';
  const [scheme, encoded] = header.split(' ');
  if (scheme !== 'Basic' || !encoded) return unauthorized();

  let decoded;
  try {
    decoded = new TextDecoder().decode(
      Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)),
    );
  } catch {
    return unauthorized('Invalid credentials');
  }

  const sep = decoded.indexOf(':');
  if (sep === -1) return unauthorized('Invalid credentials');
  const user = decoded.slice(0, sep);
  const pass = decoded.slice(sep + 1);

  const [userOk, passOk] = await Promise.all([
    safeEqual(user, expectedUser),
    safeEqual(pass, expectedPass),
  ]);
  if (!userOk || !passOk) return unauthorized('Invalid credentials');

  const response = await next();
  // Keep protected pages out of shared caches.
  const res = new Response(response.body, response);
  res.headers.set('Cache-Control', 'private, no-store');
  res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return res;
}
