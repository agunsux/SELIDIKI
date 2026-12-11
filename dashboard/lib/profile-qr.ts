// Fixed QR v6-L, byte mode, mask 0. Supports the ASCII canonical short link (≤134 bytes).
export function profileQr(text: string) {
  if (text.length > 134 || /[^\x20-\x7e]/.test(text)) throw new Error('Invalid QR payload');
  const n = 41;
  const cells = Array.from({ length: n }, () => Array<number>(n).fill(-1));
  const put = (x: number, y: number, value: number) => { if (x >= 0 && y >= 0 && x < n && y < n) cells[y][x] = value; };
  for (const [cx,cy] of [[3,3],[n-4,3],[3,n-4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
    const d = Math.max(Math.abs(x), Math.abs(y)); put(cx+x,cy+y, +(d !== 2 && d !== 4));
  }
  for (let i = 8; i < n-8; i++) { put(i,6,1-i%2); put(6,i,1-i%2); }
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) put(34+x,34+y, +(Math.max(Math.abs(x),Math.abs(y)) !== 1));
  const format = (i: number) => (0x77c4 >> i) & 1;
  for (let i = 0; i < 6; i++) put(8,i,format(i));
  put(8,7,format(6)); put(8,8,format(7)); put(7,8,format(8));
  for (let i = 9; i < 15; i++) put(14-i,8,format(i));
  for (let i = 0; i < 8; i++) put(n-1-i,8,format(i));
  for (let i = 8; i < 15; i++) put(8,n-15+i,format(i));
  put(8,n-8,1);

  const bits: number[] = [];
  const add = (value: number, length: number) => { for (let i = length-1; i >= 0; i--) bits.push((value >> i) & 1); };
  add(4,4); add(text.length,8);
  for (const char of text) add(char.charCodeAt(0),8);
  add(0,4);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i,i+8).reduce((a,b) => (a << 1) | b, 0));
  for (let i = 0; data.length < 136; i++) data.push(i%2 ? 17 : 236);
  const multiply = (a: number, b: number) => {
    let value = 0;
    for (; b; b >>= 1) { if (b & 1) value ^= a; a = (a << 1) ^ (a & 128 ? 0x11d : 0); }
    return value;
  };
  let polynomial = [1];
  for (let i = 0, root = 1; i < 18; i++, root = multiply(root,2)) {
    polynomial = [...polynomial,0].map((a,j) => a ^ (j ? multiply(polynomial[j-1],root) : 0));
  }
  const ecc = (block: number[]) => {
    const residue = [...block, ...Array<number>(18).fill(0)];
    for (let i = 0; i < 68; i++) {
      const factor = residue[i];
      for (let j = 1; j <= 18; j++) residue[i+j] ^= multiply(polynomial[j],factor);
    }
    return residue.slice(68);
  };
  const a = data.slice(0,68), b = data.slice(68), ax = ecc(a), bx = ecc(b);
  const bytes = [...a.flatMap((v,i) => [v,b[i]]), ...ax.flatMap((v,i) => [v,bx[i]])];
  let index = 0;
  for (let right = n-1, up = true; right >= 1; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let i = 0; i < n; i++) for (let x = right; x >= right-1; x--) {
      const y = up ? n-1-i : i;
      if (cells[y][x] !== -1) continue;
      put(x,y, (((bytes[index >> 3] || 0) >> (7-index%8)) & 1) ^ (1-(x+y)%2));
      index++;
    }
  }
  return cells.map((row,y) => row.map((cell,x) => cell === 1 ? `M${x+4} ${y+4}h1v1h-1z` : '').join('')).join('');
}