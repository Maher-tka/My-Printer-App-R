// Newer Chromium builds convert typed arrays directly. Keep a bounded
// fallback for older browsers and Node versions used in the test suite.
export function encodeBytes(bytes: Uint8Array): string {
  const native = (bytes as Uint8Array & { toBase64?: () => string }).toBase64
  if (native) return native.call(bytes)
  const chunks: string[] = []
  // A multiple of three avoids padding between chunks.
  const size = 3 * 8192
  for (let start = 0; start < bytes.length; start += size) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(start, start + size))))
  }
  return chunks.join('')
}

export function decodeBytes(value: string): Uint8Array<ArrayBuffer> {
  const native = (
    Uint8Array as typeof Uint8Array & {
      fromBase64?: (input: string) => Uint8Array<ArrayBuffer>
    }
  ).fromBase64
  if (native) return native.call(Uint8Array, value)
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}
