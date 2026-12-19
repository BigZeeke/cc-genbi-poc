// Browser-safe. The page and the server must measure size the same way,
// so both use TextEncoder instead of Buffer.
const textEncoder = new TextEncoder();

export function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).length;
}
