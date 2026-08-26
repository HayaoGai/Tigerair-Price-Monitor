import type { Env } from './db'

/**
 * Cloudflare Access（Zero Trust）JWT 驗證 —— 縱深防禦。
 *
 * Access 已在邊緣擋下未授權流量，這層是為了防止 workers.dev 預設網域
 * 或未套用 Access 的路徑被直接存取。未設定 ACCESS_TEAM_DOMAIN 時自動略過，
 * 因此本機開發與尚未設定 Zero Trust 的階段都能正常運作。
 */

interface Jwk {
  kid: string
  kty: string
  alg: string
  use?: string
  n: string
  e: string
}

const JWKS_TTL_MS = 60 * 60 * 1000
let jwksCache: { url: string; keys: Map<string, CryptoKey>; fetchedAt: number } | null = null

function b64urlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function loadKeys(teamDomain: string): Promise<Map<string, CryptoKey>> {
  const url = `https://${teamDomain}/cdn-cgi/access/certs`
  if (jwksCache && jwksCache.url === url && Date.now() - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys
  }

  const res = await fetch(url, { signal: AbortSignal.timeout(5_000) })
  if (!res.ok) throw new Error(`無法取得 Access 公鑰：HTTP ${res.status}`)
  const { keys } = (await res.json()) as { keys: Jwk[] }

  const map = new Map<string, CryptoKey>()
  for (const jwk of keys) {
    if (jwk.kty !== 'RSA') continue
    const key = await crypto.subtle.importKey(
      'jwk',
      { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    )
    map.set(jwk.kid, key)
  }

  jwksCache = { url, keys: map, fetchedAt: Date.now() }
  return map
}

export type AccessResult =
  | { ok: true; email?: string; skipped?: boolean }
  | { ok: false; reason: string }

export async function verifyAccess(request: Request, env: Env): Promise<AccessResult> {
  const teamDomain = env.ACCESS_TEAM_DOMAIN?.trim()
  if (!teamDomain) return { ok: true, skipped: true }

  const token =
    request.headers.get('Cf-Access-Jwt-Assertion') ??
    /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(request.headers.get('Cookie') ?? '')?.[1]
  if (!token) return { ok: false, reason: '缺少 Access token' }

  const parts = token.split('.')
  if (parts.length !== 3) return { ok: false, reason: 'Access token 格式錯誤' }
  const [headerB64, payloadB64, signatureB64] = parts

  let header: { kid?: string; alg?: string }
  let payload: { aud?: string | string[]; iss?: string; exp?: number; nbf?: number; email?: string }
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(headerB64)))
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(payloadB64)))
  } catch {
    return { ok: false, reason: 'Access token 無法解析' }
  }

  if (header.alg !== 'RS256') return { ok: false, reason: `不支援的簽章演算法 ${header.alg}` }
  if (!header.kid) return { ok: false, reason: 'Access token 缺少 kid' }

  const keys = await loadKeys(teamDomain)
  const key = keys.get(header.kid)
  if (!key) return { ok: false, reason: '找不到對應的 Access 公鑰' }

  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64urlToBytes(signatureB64),
    new TextEncoder().encode(`${headerB64}.${payloadB64}`),
  )
  if (!valid) return { ok: false, reason: 'Access token 簽章驗證失敗' }

  const nowSec = Math.floor(Date.now() / 1000)
  if (payload.exp !== undefined && nowSec >= payload.exp) return { ok: false, reason: 'Access token 已過期' }
  if (payload.nbf !== undefined && nowSec < payload.nbf) return { ok: false, reason: 'Access token 尚未生效' }
  if (payload.iss !== `https://${teamDomain}`) return { ok: false, reason: 'Access token issuer 不符' }

  const expectedAud = env.ACCESS_AUD?.trim()
  if (expectedAud) {
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
    if (!aud.includes(expectedAud)) return { ok: false, reason: 'Access token aud 不符' }
  }

  return { ok: true, email: payload.email }
}
