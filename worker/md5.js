/**
 * MD5 hex digest. Mailchimp member IDs are md5(lowercase email).
 * Web Crypto in Workers does not include MD5.
 * @param {string} text
 */
export function md5Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const words = md5Words(bytes);
  return words.map(wordToHex).join("");
}

/**
 * @param {Uint8Array} bytes
 * @returns {number[]}
 */
function md5Words(bytes) {
  const originalLength = bytes.length;
  const bitLength = originalLength * 8;
  const paddedLength = (((originalLength + 8) >> 6) + 1) << 6;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[originalLength] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, bitLength, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x100000000), true);

  let a = 0x67452301;
  let b = 0xefcdab89;
  let c = 0x98badcfe;
  let d = 0x10325476;

  for (let offset = 0; offset < paddedLength; offset += 64) {
    const chunk = new Int32Array(16);
    for (let i = 0; i < 16; i += 1) {
      chunk[i] = view.getInt32(offset + i * 4, true);
    }

    let aa = a;
    let bb = b;
    let cc = c;
    let dd = d;

    aa = ff(aa, bb, cc, dd, chunk[0], 7, 0xd76aa478);
    dd = ff(dd, aa, bb, cc, chunk[1], 12, 0xe8c7b756);
    cc = ff(cc, dd, aa, bb, chunk[2], 17, 0x242070db);
    bb = ff(bb, cc, dd, aa, chunk[3], 22, 0xc1bdceee);
    aa = ff(aa, bb, cc, dd, chunk[4], 7, 0xf57c0faf);
    dd = ff(dd, aa, bb, cc, chunk[5], 12, 0x4787c62a);
    cc = ff(cc, dd, aa, bb, chunk[6], 17, 0xa8304613);
    bb = ff(bb, cc, dd, aa, chunk[7], 22, 0xfd469501);
    aa = ff(aa, bb, cc, dd, chunk[8], 7, 0x698098d8);
    dd = ff(dd, aa, bb, cc, chunk[9], 12, 0x8b44f7af);
    cc = ff(cc, dd, aa, bb, chunk[10], 17, 0xffff5bb1);
    bb = ff(bb, cc, dd, aa, chunk[11], 22, 0x895cd7be);
    aa = ff(aa, bb, cc, dd, chunk[12], 7, 0x6b901122);
    dd = ff(dd, aa, bb, cc, chunk[13], 12, 0xfd987193);
    cc = ff(cc, dd, aa, bb, chunk[14], 17, 0xa679438e);
    bb = ff(bb, cc, dd, aa, chunk[15], 22, 0x49b40821);

    aa = gg(aa, bb, cc, dd, chunk[1], 5, 0xf61e2562);
    dd = gg(dd, aa, bb, cc, chunk[6], 9, 0xc040b340);
    cc = gg(cc, dd, aa, bb, chunk[11], 14, 0x265e5a51);
    bb = gg(bb, cc, dd, aa, chunk[0], 20, 0xe9b6c7aa);
    aa = gg(aa, bb, cc, dd, chunk[5], 5, 0xd62f105d);
    dd = gg(dd, aa, bb, cc, chunk[10], 9, 0x02441453);
    cc = gg(cc, dd, aa, bb, chunk[15], 14, 0xd8a1e681);
    bb = gg(bb, cc, dd, aa, chunk[4], 20, 0xe7d3fbc8);
    aa = gg(aa, bb, cc, dd, chunk[9], 5, 0x21e1cde6);
    dd = gg(dd, aa, bb, cc, chunk[14], 9, 0xc33707d6);
    cc = gg(cc, dd, aa, bb, chunk[3], 14, 0xf4d50d87);
    bb = gg(bb, cc, dd, aa, chunk[8], 20, 0x455a14ed);
    aa = gg(aa, bb, cc, dd, chunk[13], 5, 0xa9e3e905);
    dd = gg(dd, aa, bb, cc, chunk[2], 9, 0xfcefa3f8);
    cc = gg(cc, dd, aa, bb, chunk[7], 14, 0x676f02d9);
    bb = gg(bb, cc, dd, aa, chunk[12], 20, 0x8d2a4c8a);

    aa = hh(aa, bb, cc, dd, chunk[5], 4, 0xfffa3942);
    dd = hh(dd, aa, bb, cc, chunk[8], 11, 0x8771f681);
    cc = hh(cc, dd, aa, bb, chunk[11], 16, 0x6d9d6122);
    bb = hh(bb, cc, dd, aa, chunk[14], 23, 0xfde5380c);
    aa = hh(aa, bb, cc, dd, chunk[1], 4, 0xa4beea44);
    dd = hh(dd, aa, bb, cc, chunk[4], 11, 0x4bdecfa9);
    cc = hh(cc, dd, aa, bb, chunk[7], 16, 0xf6bb4b60);
    bb = hh(bb, cc, dd, aa, chunk[10], 23, 0xbebfbc70);
    aa = hh(aa, bb, cc, dd, chunk[13], 4, 0x289b7ec6);
    dd = hh(dd, aa, bb, cc, chunk[0], 11, 0xeaa127fa);
    cc = hh(cc, dd, aa, bb, chunk[3], 16, 0xd4ef3085);
    bb = hh(bb, cc, dd, aa, chunk[6], 23, 0x04881d05);
    aa = hh(aa, bb, cc, dd, chunk[9], 4, 0xd9d4d039);
    dd = hh(dd, aa, bb, cc, chunk[12], 11, 0xe6db99e5);
    cc = hh(cc, dd, aa, bb, chunk[15], 16, 0x1fa27cf8);
    bb = hh(bb, cc, dd, aa, chunk[2], 23, 0xc4ac5665);

    aa = ii(aa, bb, cc, dd, chunk[0], 6, 0xf4292244);
    dd = ii(dd, aa, bb, cc, chunk[7], 10, 0x432aff97);
    cc = ii(cc, dd, aa, bb, chunk[14], 15, 0xab9423a7);
    bb = ii(bb, cc, dd, aa, chunk[5], 21, 0xfc93a039);
    aa = ii(aa, bb, cc, dd, chunk[12], 6, 0x655b59c3);
    dd = ii(dd, aa, bb, cc, chunk[3], 10, 0x8f0ccc92);
    cc = ii(cc, dd, aa, bb, chunk[10], 15, 0xffeff47d);
    bb = ii(bb, cc, dd, aa, chunk[1], 21, 0x85845dd1);
    aa = ii(aa, bb, cc, dd, chunk[8], 6, 0x6fa87e4f);
    dd = ii(dd, aa, bb, cc, chunk[15], 10, 0xfe2ce6e0);
    cc = ii(cc, dd, aa, bb, chunk[6], 15, 0xa3014314);
    bb = ii(bb, cc, dd, aa, chunk[13], 21, 0x4e0811a1);
    aa = ii(aa, bb, cc, dd, chunk[4], 6, 0xf7537e82);
    dd = ii(dd, aa, bb, cc, chunk[11], 10, 0xbd3af235);
    cc = ii(cc, dd, aa, bb, chunk[2], 15, 0x2ad7d2bb);
    bb = ii(bb, cc, dd, aa, chunk[9], 21, 0xeb86d391);

    a = add(a, aa);
    b = add(b, bb);
    c = add(c, cc);
    d = add(d, dd);
  }

  return [a, b, c, d];
}

function ff(a, b, c, d, x, s, t) {
  return cmn((b & c) | (~b & d), a, b, x, s, t);
}
function gg(a, b, c, d, x, s, t) {
  return cmn((b & d) | (c & ~d), a, b, x, s, t);
}
function hh(a, b, c, d, x, s, t) {
  return cmn(b ^ c ^ d, a, b, x, s, t);
}
function ii(a, b, c, d, x, s, t) {
  return cmn(c ^ (b | ~d), a, b, x, s, t);
}
function cmn(q, a, b, x, s, t) {
  return add(rol(add(add(a, q), add(x, t)), s), b);
}
function rol(value, shift) {
  return (value << shift) | (value >>> (32 - shift));
}
function add(left, right) {
  return (left + right) | 0;
}
/**
 * @param {number} word
 */
function wordToHex(word) {
  let hex = "";
  for (let i = 0; i < 4; i += 1) {
    hex += ((word >> (i * 8)) & 0xff).toString(16).padStart(2, "0");
  }
  return hex;
}
