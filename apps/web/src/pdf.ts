/** The page's own copy of one of BEA's PDFs, the committed one (vite.config.ts puts them there). */
export async function loadPdf(file: string): Promise<Uint8Array> {
  const res = await fetch(`pdf/${file}`);
  if (!res.ok) throw new Error(`pdf/${file}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}
