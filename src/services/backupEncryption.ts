// Portable backups use Web Crypto. The passphrase never crosses the native bridge.
const format = 'bsp-planner-encrypted';
const encoder = new TextEncoder();
export type Envelope = { format: typeof format; version: 1; salt: string; iv: string; body: string };
export type BackupKey = { key: CryptoKey; salt: string };
const maxBytes = 64 * 1024 * 1024;

function encode(bytes: Uint8Array) {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 16384) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 16384)));
  }
  return btoa(parts.join(''));
}

function decode(value: string) {
  const raw = atob(value);
  const result = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) result[i] = raw.charCodeAt(i);
  return result;
}

export function isEnvelope(value: unknown): value is Envelope {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<Envelope>;
  return row.format === format && row.version === 1 && Object.keys(row).length === 5
    && typeof row.salt === 'string' && row.salt.length === 24
    && typeof row.iv === 'string' && row.iv.length === 16
    && typeof row.body === 'string' && row.body.length >= 24 && row.body.length <= maxBytes;
}

export async function backupKey(passphrase: string, salt = encode(crypto.getRandomValues(new Uint8Array(16)))): Promise<BackupKey> {
  if (passphrase.trim().length < 12) throw new Error('Use at least 12 characters.');
  const bytes = decode(salt);
  if (bytes.length !== 16) throw new Error('Invalid salt.');
  const base = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: bytes, hash: 'SHA-256', iterations: 600000 },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
  return { key, salt };
}

const parameters = (iv: Uint8Array<ArrayBuffer>, purpose: 'check' | 'data') =>
  ({ name: 'AES-GCM', iv, additionalData: encoder.encode(format + '/1/' + purpose), tagLength: 128 });

export async function sealBackup(raw: string, material: BackupKey, purpose: 'check' | 'data' = 'data'): Promise<Envelope> {
  const bytes = encoder.encode(raw);
  if (4 * Math.ceil((bytes.length + 16) / 3) + 256 > maxBytes) throw new Error('Encrypted backup exceeds the restore limit.');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(parameters(iv, purpose), material.key, bytes);
  return { format, version: 1, salt: material.salt, iv: encode(iv), body: encode(new Uint8Array(encrypted)) };
}

export async function openBackup(value: Envelope, material: BackupKey, purpose: 'check' | 'data' = 'data') {
  if (!isEnvelope(value) || value.salt !== material.salt) throw new Error('Invalid backup.');
  const iv = decode(value.iv);
  if (iv.length !== 12) throw new Error('Invalid backup.');
  const data = await crypto.subtle.decrypt(parameters(iv, purpose), material.key, decode(value.body));
  return new TextDecoder('utf-8', { fatal: true }).decode(data);
}
