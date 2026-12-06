import { SignJWT, jwtVerify } from 'jose';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';

const COOKIE_NAME = 'fitcoach_session';
const encoder = new TextEncoder();
const SESSION_SECONDS = 60 * 60 * 24 * 10;

function randomToken(byteLength = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}

export function getSecret(env = {}) {
  const value = env.JWT_SECRET;
  if (!value || value.length < 32) throw new Error('JWT_SECRET must be configured with at least 32 characters.');
  return encoder.encode(value);
}

export async function createSession(user, env = {}) {
  const csrfToken = randomToken(32);
  const token = await new SignJWT({
    role: user.role,
    email: user.email,
    sv: Number(user.session_version ?? 1),
    csrf: csrfToken
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(user.id)
    .setJti(randomToken(16))
    .setIssuedAt()
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(getSecret(env));
  return { token, csrfToken };
}

export async function readSession(c) {
  const token = getCookie(c, COOKIE_NAME);
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecret(c.env || {}), { algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null;
    return {
      id: payload.sub,
      role: payload.role,
      email: payload.email,
      sessionVersion: Number.isInteger(payload.sv) ? payload.sv : 1,
      csrfToken: typeof payload.csrf === 'string' ? payload.csrf : null
    };
  } catch {
    return null;
  }
}

export function attachSession(c, token) {
  const isProduction = new URL(c.req.url).protocol === 'https:';
  setCookie(c, COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'Strict',
    path: '/',
    maxAge: SESSION_SECONDS
  });
}

export function clearSession(c) {
  const isProduction = new URL(c.req.url).protocol === 'https:';
  deleteCookie(c, COOKIE_NAME, { path: '/', secure: isProduction, httpOnly: true, sameSite: 'Strict' });
}
