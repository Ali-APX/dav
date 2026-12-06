
const PBKDF2_ITERATIONS = 100_000;
const KEY_LENGTH_BITS = 256;
const encoder = new TextEncoder();

function base64UrlEncode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(value) {
  const normalized = String(value).replaceAll('-', '+').replaceAll('_', '/');
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

async function derive(password, salt, iterations) {
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  return new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
      material,
      KEY_LENGTH_BITS
    )
  );
}

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false;

  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ right[index];
  }

  return difference === 0;
}

export function validatePassword(password, minimum = 12) {
  const value = String(password ?? '');
  const byteLength = encoder.encode(value).length;

  return value.trim().length >= minimum &&
    value.length <= 128 &&
    byteLength <= 512;
}

export async function hashPassword(password) {
  if (!validatePassword(password)) {
    throw new Error('Password must contain 12-128 characters and no more than 512 UTF-8 bytes.');
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const derived = await derive(password, salt, PBKDF2_ITERATIONS);

  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${base64UrlEncode(salt)}$${base64UrlEncode(derived)}`;
}

export async function verifyPassword(password, storedHash) {
  const value = String(password ?? '');
  const encoded = String(storedHash ?? '');

  if (!value || value.length > 128 || encoder.encode(value).length > 512) {
    return { valid: false, needsUpgrade: false };
  }

  if (encoded.startsWith('pbkdf2-sha256$')) {
    try {
      const [, iterationText, saltText, hashText] = encoded.split('$');
      const iterations = Number(iterationText);

      if (
        !Number.isInteger(iterations) ||
        iterations < 100_000 ||
        iterations > 100_000
      ) {
        return { valid: false, needsUpgrade: false };
      }

      const salt = base64UrlDecode(saltText);
      const expected = base64UrlDecode(hashText);

      if (salt.length !== 16 || expected.length !== KEY_LENGTH_BITS / 8) {
        return { valid: false, needsUpgrade: false };
      }

      const actual = await derive(value, salt, iterations);

      return {
        valid: constantTimeEqual(actual, expected),
        needsUpgrade: false
      };
    } catch {
      return { valid: false, needsUpgrade: false };
    }
  }

  if (/^\$2[aby]\$/.test(encoded)) {
    try {
      const { compare } = await import('bcryptjs');
      return {
        valid: await compare(value, encoded),
        needsUpgrade: true
      };
    } catch {
      return { valid: false, needsUpgrade: false };
    }
  }

  return { valid: false, needsUpgrade: false };
}
