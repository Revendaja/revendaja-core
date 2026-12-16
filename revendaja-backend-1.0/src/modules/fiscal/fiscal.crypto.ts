import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

// Cifra dos tokens do emissor guardados no banco (AES-256-GCM). Com o token de uma empresa dá para
// emitir nota em nome dela, então um vazamento só do banco não pode bastar: a chave fica no ambiente.
const VERSION = 'v1';

function deriveKey(secret: string): Buffer {
  return createHash('sha256').update(secret).digest();
}

export function encryptSecret(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(secret), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), data]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
    .join(':');
}

export function decryptSecret(value: string, secret: string): string {
  const [version, iv, tag, data] = value.split(':');
  if (version !== VERSION || !iv || !tag || data === undefined) {
    throw new Error('Segredo cifrado em formato desconhecido.');
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    deriveKey(secret),
    Buffer.from(iv, 'base64url'),
    {
      authTagLength: 16,
    },
  );
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(data, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
