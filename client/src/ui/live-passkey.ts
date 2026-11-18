// Passkey no navegador (WebAuthn). O desafio vem do núcleo e o Windows Hello pede a confirmação da pessoa. Nada daqui
// guarda a chave privada: ela nunca sai do aparelho. O núcleo confere a assinatura.
const toB64url = (b: ArrayBuffer): string => {
  let s = '';
  for (const byte of new Uint8Array(b)) s += String.fromCharCode(byte);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const bytes = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>;

export const RP_ID = 'localhost';
const TIMEOUT_MS = 20_000;

export interface PasskeyProof {
  credentialId: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
}

/** Assina o desafio. Falha ou cancelamento: exceção; a tela diz que nada foi enviado. */
export async function signChallenge(challenge: string): Promise<PasskeyProof> {
  const cred = (await navigator.credentials.get({ publicKey: { challenge: bytes(challenge), rpId: RP_ID, userVerification: 'required', timeout: TIMEOUT_MS } })) as PublicKeyCredential | null;
  if (!cred) throw new Error('sem resposta');
  const r = cred.response as AuthenticatorAssertionResponse;
  return { credentialId: toB64url(cred.rawId), clientDataJSON: toB64url(r.clientDataJSON), authenticatorData: toB64url(r.authenticatorData), signature: toB64url(r.signature) };
}

export interface PasskeyRegistration {
  credentialId: string;
  publicKey: string;
  algorithm: number;
  clientDataJSON: string;
}

export async function createPasskey(challenge: string): Promise<PasskeyRegistration> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: bytes(challenge),
      rp: { id: RP_ID, name: 'OpenSpread' },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'openspread', displayName: 'OpenSpread' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      attestation: 'none',
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error('sem resposta');
  const r = cred.response as AuthenticatorAttestationResponse;
  const key = r.getPublicKey();
  if (!key) throw new Error('o aparelho não entregou a chave pública');
  return { credentialId: toB64url(cred.rawId), publicKey: toB64url(key), algorithm: r.getPublicKeyAlgorithm(), clientDataJSON: toB64url(r.clientDataJSON) };
}
