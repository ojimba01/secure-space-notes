import { readRemittance, type Remittance, type TextItem } from '@/lib/remittance/read';

/** Read a remittance PDF's text layer in the browser. The file goes nowhere. */
export async function readRemittancePdf(bytes: ArrayBuffer): Promise<Remittance> {
  const { pdfjs } = await import('react-pdf');
  await import('@/lib/pdfWorker');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
  const items: TextItem[] = [];
  try {
    for (let n = 1; n <= Math.min(doc.numPages, 200); n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      for (const i of content.items) {
        if (!('str' in i) || !i.str.trim()) continue;
        items.push({ page: n, x: i.transform[4], y: i.transform[5], str: i.str });
      }
    }
  } finally {
    await doc.destroy().catch(() => {});
  }
  return readRemittance(items);
}
