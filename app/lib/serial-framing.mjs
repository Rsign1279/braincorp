/**
 * Newline-delimited serial line framer (LF or CRLF).
 * DOM-free and dependency-free so Node tests can feed chunked bytes.
 */
export function createLineFramer() {
  let buf = "";

  function decode(chunk) {
    if (chunk == null) return "";
    if (typeof chunk === "string") return chunk;
    if (chunk instanceof Uint8Array) return new TextDecoder().decode(chunk);
    if (ArrayBuffer.isView(chunk)) {
      return new TextDecoder().decode(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    }
    return String(chunk);
  }

  return {
    push(chunk) {
      buf += decode(chunk);
      const lines = [];
      for (;;) {
        const nl = buf.indexOf("\n");
        if (nl < 0) break;
        let line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (line.endsWith("\r")) line = line.slice(0, -1);
        lines.push(line);
      }
      return lines;
    },
    rest() {
      return buf;
    },
    reset() {
      buf = "";
    },
  };
}
