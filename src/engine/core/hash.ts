/** FNV-1a 32-bit hash, used for deterministic state fingerprints. */
export class Fnv1a {
  private h = 0x811c9dc5;

  num(v: number): this {
    // Hash the IEEE-754 bit pattern so 0.1 + 0.2 vs 0.3 differences are caught.
    f64[0] = v;
    this.u32(u32[0]);
    this.u32(u32[1]);
    return this;
  }

  u32(v: number): this {
    for (let i = 0; i < 4; i++) {
      this.h ^= (v >>> (i * 8)) & 0xff;
      this.h = Math.imul(this.h, 0x01000193);
    }
    return this;
  }

  str(s: string): this {
    for (let i = 0; i < s.length; i++) {
      this.h ^= s.charCodeAt(i) & 0xff;
      this.h = Math.imul(this.h, 0x01000193);
    }
    return this;
  }

  digest(): string {
    return (this.h >>> 0).toString(16).padStart(8, '0');
  }
}

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
