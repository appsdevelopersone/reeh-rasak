// أحرف كبيرة + أرقام، باستثناء المتشابهة بصريًا: 0,O,1,I,L (راجع FR-02)
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function generateShareCode(): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  }
  return code;
}
