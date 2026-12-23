// Must match ticketCode in internal/app/keys.go.
export const STEP = 30;

const enc = new TextEncoder();

export async function ticketCode(secret: string, event: string, reg: string, step: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const body = `${event}.${reg}.${step}`;
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  const b64 = btoa(String.fromCharCode(...sig)).replaceAll("+", "-").replaceAll("/", "_");
  return `F1.${body}.${b64.slice(0, 16)}`;
}
