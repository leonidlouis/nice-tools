const format = new TextEncoder().encode('NTENC1');
const headerLength = format.length + 16 + 12;
export const ENCRYPTION_LIMIT = 32 * 1024 * 1024;

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, usage: 'encrypt' | 'decrypt') {
  if (!password) throw new Error('Enter a password.');
  const input = new TextEncoder().encode(password);
  const secret = await crypto.subtle.importKey('raw', input, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }, secret,
    { name: 'AES-GCM', length: 256 }, false, [usage],
  );
}

export async function encryptLocal(input: ArrayBuffer, password: string) {
  if (input.byteLength > ENCRYPTION_LIMIT) throw new Error('Choose up to 32 MB of input.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const header = new Uint8Array(headerLength);
  header.set(format);
  header.set(salt, format.length);
  header.set(iv, format.length + salt.length);
  const key = await deriveKey(password, salt, 'encrypt');
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, key, input);
  const bytes = new Uint8Array(headerLength + encrypted.byteLength);
  bytes.set(header);
  bytes.set(new Uint8Array(encrypted), headerLength);
  return bytes;
}

export async function decryptLocal(input: ArrayBuffer, password: string) {
  const bytes = new Uint8Array(input);
  if (bytes.length > ENCRYPTION_LIMIT + headerLength + 16 || bytes.length < headerLength + 16 ||
      !format.every((byte, index) => bytes[index] === byte)) {
    throw new Error('Choose valid NTENC1 data created by Nice Tools.');
  }
  const salt = bytes.subarray(format.length, format.length + 16);
  const iv = bytes.subarray(format.length + 16, headerLength);
  const key = await deriveKey(password, salt, 'decrypt');
  try {
    return await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: bytes.subarray(0, headerLength) }, key, bytes.subarray(headerLength),
    );
  } catch {
    throw new Error('The password is incorrect or the encrypted data was changed.');
  }
}
