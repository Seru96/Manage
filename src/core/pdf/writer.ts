/**
 * Generador de PDF mínimo, sin dependencias: páginas con rectángulos, líneas, polígonos y
 * texto en Helvetica (fuente estándar, no se incrusta). Coordenadas en puntos con el origen
 * arriba a la izquierda, como en pantalla. El texto va en WinAnsiEncoding (acentos, ñ, €…).
 */
import { HELVETICA, HELVETICA_BOLD } from './metrics';

/** Gris (0 negro … 1 blanco) o RGB 0-1. */
export type Color = number | [number, number, number];

const SPECIAL: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c,
  'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b,
  'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f, '−': 0x2d, '·': 0xb7,
};
/** Códigos WinAnsi de un texto (lo que no existe en esa tabla sale como «?»). */
export function winAnsi(s: string): number[] {
  const out: number[] = [];
  for (const ch of s.normalize('NFC')) {
    const c = ch.codePointAt(0)!;
    if (ch in SPECIAL) out.push(SPECIAL[ch]!);
    else if ((c >= 32 && c < 127) || (c >= 0xa0 && c <= 0xff)) out.push(c);
    else if (c === 9 || c === 10 || c === 13) out.push(32);
    else out.push(63);
  }
  return out;
}

/** Ancho de un texto en puntos. */
export function textWidth(s: string, size: number, bold = false): number {
  const table = bold ? HELVETICA_BOLD : HELVETICA;
  let w = 0;
  for (const c of winAnsi(s)) w += table[c - 32] ?? 556;
  return (w * size) / 1000;
}

/** Recorta un texto con «…» para que quepa en `max` puntos. */
export function fitText(s: string, max: number, size: number, bold = false): string {
  if (textWidth(s, size, bold) <= max) return s;
  let lo = 0, hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (textWidth(`${s.slice(0, mid).trimEnd()}…`, size, bold) <= max) lo = mid; else hi = mid - 1;
  }
  return lo ? `${s.slice(0, lo).trimEnd()}…` : '';
}

const n = (v: number) => (Math.round(v * 100) / 100).toString();
const pdfString = (s: string) => `(${winAnsi(s).map((c) => (c === 40 || c === 41 || c === 92 ? `\\${String.fromCharCode(c)}` : c > 126 ? `\\${c.toString(8).padStart(3, '0')}` : String.fromCharCode(c))).join('')})`;
const colorOps = (c: Color, stroke: boolean) =>
  (typeof c === 'number' ? `${n(c)} ${stroke ? 'G' : 'g'}` : `${n(c[0])} ${n(c[1])} ${n(c[2])} ${stroke ? 'RG' : 'rg'}`);

export interface TextOptions { size?: number; bold?: boolean; color?: Color; align?: 'left' | 'right' | 'center' }

export class PdfPage {
  readonly ops: string[] = [];
  constructor(readonly width: number, readonly height: number) {}
  private y(v: number) { return n(this.height - v); }

  save() { this.ops.push('q'); return this; }
  restore() { this.ops.push('Q'); return this; }
  fill(c: Color) { this.ops.push(colorOps(c, false)); return this; }
  stroke(c: Color) { this.ops.push(colorOps(c, true)); return this; }
  lineWidth(w: number) { this.ops.push(`${n(w)} w`); return this; }
  dash(pattern: number[] = []) { this.ops.push(`[${pattern.map(n).join(' ')}] 0 d`); return this; }

  /** Rectángulo: 'f' relleno, 'S' borde, 'B' las dos cosas. */
  rect(x: number, y: number, w: number, h: number, mode: 'f' | 'S' | 'B' = 'f') {
    this.ops.push(`${n(x)} ${this.y(y + h)} ${n(w)} ${n(h)} re ${mode}`);
    return this;
  }
  line(x1: number, y1: number, x2: number, y2: number) {
    this.ops.push(`${n(x1)} ${this.y(y1)} m ${n(x2)} ${this.y(y2)} l S`);
    return this;
  }
  polygon(points: [number, number][], mode: 'f' | 'S' | 'B' = 'f') {
    const [first, ...rest] = points;
    if (!first) return this;
    this.ops.push(`${n(first[0])} ${this.y(first[1])} m ${rest.map(([x, y]) => `${n(x)} ${this.y(y)} l`).join(' ')} h ${mode}`);
    return this;
  }
  /** A partir de aquí (hasta `restore`) solo se pinta dentro del rectángulo. */
  clip(x: number, y: number, w: number, h: number) {
    this.ops.push(`${n(x)} ${this.y(y + h)} ${n(w)} ${n(h)} re W n`);
    return this;
  }
  /** Texto con la línea base en `y`. */
  text(s: string, x: number, y: number, o: TextOptions = {}) {
    if (!s) return this;
    const size = o.size ?? 8;
    const w = o.align && o.align !== 'left' ? textWidth(s, size, o.bold) : 0;
    const left = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x;
    this.ops.push(`BT /${o.bold ? 'F2' : 'F1'} ${n(size)} Tf ${colorOps(o.color ?? 0, false)} ${n(left)} ${this.y(y)} Td ${pdfString(s)} Tj ET`);
    return this;
  }
}

export class PdfDoc {
  readonly pages: PdfPage[] = [];
  constructor(readonly info: { title?: string; author?: string } = {}) {}

  addPage(width: number, height: number) {
    const p = new PdfPage(width, height);
    this.pages.push(p);
    return p;
  }

  toBytes(): Uint8Array {
    // Objetos: 1 catálogo, 2 páginas, 3-4 fuentes, 5 info, y por página: página + contenido.
    const objs: string[] = [];
    const kids = this.pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ');
    objs.push('<< /Type /Catalog /Pages 2 0 R >>');
    objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${this.pages.length} >>`);
    objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const d = new Date();
    const pad = (v: number) => String(v).padStart(2, '0');
    const stamp = `D:${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    objs.push(`<< /Producer (Manage) /Creator (Manage) /CreationDate (${stamp})${this.info.title ? ` /Title ${pdfString(this.info.title)}` : ''}${this.info.author ? ` /Author ${pdfString(this.info.author)}` : ''} >>`);
    this.pages.forEach((p, i) => {
      const content = p.ops.join('\n');
      objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(p.width)} ${n(p.height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`);
      objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    });
    // Todo es ASCII (el texto va con escapes octales), así que la longitud en caracteres es la de bytes.
    let out = '%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n';
    const header = new TextEncoder().encode(out).length - out.length;
    const offsets: number[] = [];
    objs.forEach((o, i) => { offsets.push(out.length + header); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length + header;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return new TextEncoder().encode(out);
  }
}
