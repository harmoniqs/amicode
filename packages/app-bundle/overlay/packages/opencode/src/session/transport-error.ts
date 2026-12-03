// #1969: transient transport errors (TLS handshake, socket, connect timeout).
//
// undici throws TypeError("fetch failed") and puts the real error in `cause`
// (sometimes two or three levels down, behind an SDK wrapper). The code, host
// and certificate subject live on that inner error. This module finds them so
// the session can (a) retry the transient ones and (b) name the failure when the
// retry budget runs out, instead of showing a bare "fetch failed" or a stack.

/** The transport error codes that are retried: the TLS and handshake family,
 *  broken pipes, and undici's socket and connect-timeout codes. A real
 *  misconfiguration or interception ends the same way, after the attempt cap,
 *  with the code and host in the message. */
export const TRANSPORT_CODE_PATTERN =
  /\b(?:ERR_TLS_[A-Z_]+|ERR_SSL_[A-Z_]+|UNABLE_TO_VERIFY_LEAF_SIGNATURE|CERT_HAS_EXPIRED|EPROTO|ECONNABORTED|EPIPE|UND_ERR_SOCKET|UND_ERR_CONNECT_TIMEOUT)\b/i

const MAX_DEPTH = 5

export type TransportDetail = {
  code: string
  host?: string
  subject?: string
  message: string
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined
}

/** The certificate subject, from the `cert` object Node attaches to TLS errors. */
function subjectOf(error: Record<string, unknown>): string | undefined {
  const subject = record(record(error.cert)?.subject)
  return text(subject?.CN) ?? text(subject?.O)
}

/** Walk `error`, `error.cause`, ... and return the first error that carries a
 *  transport code. Returns undefined for every other error. */
export function transportDetail(error: unknown): TransportDetail | undefined {
  let current: unknown = error
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const item = record(current)
    if (!item) return undefined
    const code = text(item.code)
    if (code && TRANSPORT_CODE_PATTERN.test(code)) {
      return {
        code,
        host: text(item.host) ?? text(item.hostname),
        subject: subjectOf(item),
        message: text(item.message) ?? code,
      }
    }
    current = item.cause
  }
  return undefined
}

/** A message that names the failure: the code, the host and the certificate
 *  subject when known, then the original message. */
export function transportMessage(detail: TransportDetail): string {
  const where = detail.host ? ` connecting to ${detail.host}` : ""
  const subject = detail.subject ? ` (certificate subject ${detail.subject})` : ""
  return `Transport error ${detail.code}${where}${subject}: ${detail.message}`
}
