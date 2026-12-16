import JSZip from 'jszip';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeXmlEntities(xmlText: string): string {
  return xmlText
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

function guessImageMime(fileName: string): string | null {
  const low = fileName.toLowerCase();
  if (low.endsWith('.png')) return 'image/png';
  if (low.endsWith('.jpg') || low.endsWith('.jpeg')) return 'image/jpeg';
  if (low.endsWith('.gif')) return 'image/gif';
  if (low.endsWith('.webp')) return 'image/webp';
  return null;
}

function renderRunHtml(runXml: string, imageDataByRelId: Map<string, string>): string {
  // Embedded image reference (a:blip r:embed="rIdX")
  const blipMatch = runXml.match(/r:embed="([^"]+)"/);
  if (blipMatch && imageDataByRelId.has(blipMatch[1])) {
    const src = imageDataByRelId.get(blipMatch[1])!;
    return `<img src="${src}" alt="Document graphic" style="max-width:160px;max-height:160px;object-fit:contain;border-radius:6px;display:inline-block;margin:4px 0;" />`;
  }

  const textMatches = Array.from(runXml.matchAll(/<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>/g));
  const hasTab = /<w:tab[^>]*\/>/.test(runXml);
  const hasBr = /<w:br[^>]*\/>/.test(runXml);

  if (textMatches.length === 0 && !hasTab && !hasBr) return '';

  const text = textMatches.map((m) => decodeXmlEntities(m[1])).join('');
  const isBold = /<w:b(?:\s+w:val="(?:1|true)")?\s*\/>|<w:b\/>/.test(runXml) && !/<w:b\s+w:val="(?:0|false)"\s*\/>/.test(runXml);
  const isItalic = /<w:i(?:\s+w:val="(?:1|true)")?\s*\/>|<w:i\/>/.test(runXml) && !/<w:i\s+w:val="(?:0|false)"\s*\/>/.test(runXml);
  const isUnderline = /<w:u\s+w:val="(?!none)[^"]+"/.test(runXml);

  const colorMatch = runXml.match(/<w:color\s+w:val="([0-9a-fA-F]{6})"/);
  const szMatch = runXml.match(/<w:sz\s+w:val="(\d+)"/);

  const styles: string[] = [];
  if (isBold) styles.push('font-weight:700');
  if (isItalic) styles.push('font-style:italic');
  if (isUnderline) styles.push('text-decoration:underline');
  if (colorMatch && colorMatch[1].toLowerCase() !== 'auto') {
    styles.push(`color:#${colorMatch[1]}`);
  }
  if (szMatch) {
    const pt = Math.max(9, Math.min(28, Math.round(parseInt(szMatch[1], 10) / 2)));
    styles.push(`font-size:${pt}pt`);
  }

  let safeInner = escapeHtml(text);
  if (hasTab) safeInner += '&emsp;';
  if (hasBr) safeInner += '<br/>';

  if (styles.length === 0) return safeInner;
  return `<span style="${styles.join(';')}">${safeInner}</span>`;
}

function renderParagraphHtml(pXml: string, imageDataByRelId: Map<string, string>): string {
  const runs = Array.from(pXml.matchAll(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g));
  const innerHtml = runs.map((m) => renderRunHtml(m[0], imageDataByRelId)).join('');
  if (!innerHtml.trim()) return '<div style="height:6px;"></div>';

  const jcMatch = pXml.match(/<w:jc\s+w:val="(left|center|right|both|justify)"/);
  const align = jcMatch ? (jcMatch[1] === 'both' ? 'justify' : jcMatch[1]) : 'left';
  const isListItem = /<w:numPr\b/.test(pXml);
  const styleValMatch = pXml.match(/<w:pStyle\s+w:val="([^"]+)"/);
  const styleVal = styleValMatch ? styleValMatch[1].toLowerCase() : '';
  const hasBottomBorder = /<w:pBdr>[\s\S]*?<w:bottom\b/.test(pXml);

  const pStyles: string[] = [`text-align:${align}`, 'margin:3px 0', 'line-height:1.45', 'word-break:break-word'];
  if (styleVal.includes('heading1') || styleVal === 'title') {
    pStyles.push('font-size:18px', 'font-weight:800', 'margin-top:8px');
  } else if (styleVal.includes('heading')) {
    pStyles.push('font-size:13px', 'font-weight:700', 'margin-top:10px');
  }
  if (hasBottomBorder) {
    pStyles.push('border-bottom:1px solid #cbd5e1', 'padding-bottom:3px');
  }
  if (isListItem) {
    return `<div style="display:flex;gap:8px;align-items:flex-start;${pStyles.join(';')}"><span>•</span><div style="flex:1;">${innerHtml}</div></div>`;
  }
  return `<p style="${pStyles.join(';')}">${innerHtml}</p>`;
}

function renderDocumentPartXml(xml: string, imageDataByRelId: Map<string, string>): string {
  const blocks: string[] = [];
  // Scan top-level paragraphs and tables cleanly in document order
  const blockRegex = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  let m: RegExpExecArray | null;
  while ((m = blockRegex.exec(xml)) !== null) {
    const token = m[0];
    if (token.startsWith('<w:tbl')) {
      const rows = Array.from(token.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g));
      const rowHtml = rows
        .map((r) => {
          const cells = Array.from(r[0].matchAll(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g));
          const cellHtml = cells
            .map((c) => {
              const cellParas = Array.from(c[0].matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g));
              const inner = cellParas.map((cp) => renderParagraphHtml(cp[0], imageDataByRelId)).join('');
              return `<td style="border:1px solid #e2e8f0;padding:6px 8px;vertical-align:top;">${inner}</td>`;
            })
            .join('');
          return `<tr>${cellHtml}</tr>`;
        })
        .join('');
      blocks.push(`<table style="width:100%;border-collapse:collapse;margin:8px 0;font-size:12px;"><tbody>${rowHtml}</tbody></table>`);
    } else {
      blocks.push(renderParagraphHtml(token, imageDataByRelId));
    }
  }
  return blocks.join('\n');
}

/**
 * Generates a faithful HTML representation of an uploaded .docx file directly from its
 * XML paragraphs, colors, bold/italic styles, tables, headers/footers, and embedded media.
 */
export async function renderDocxFaithfulPreviewHtml(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const imageDataByRelId = new Map<string, string>();

  const relsFile = zip.files['word/_rels/document.xml.rels'];
  if (relsFile) {
    const relsXml = await relsFile.async('string');
    const relMatches = Array.from(relsXml.matchAll(/<Relationship\s+[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g));
    for (const rm of relMatches) {
      const relId = rm[1];
      const target = rm[2].replace(/^\/+/, '');
      const fullZipPath = target.startsWith('word/') ? target : `word/${target}`;
      const mime = guessImageMime(fullZipPath);
      if (mime && zip.files[fullZipPath]) {
        const b64 = await zip.files[fullZipPath].async('base64');
        imageDataByRelId.set(relId, `data:${mime};base64,${b64}`);
      }
    }
  }

  const parts: string[] = [];
  const headerFiles = Object.keys(zip.files)
    .filter((k) => /^word\/header\d*\.xml$/i.test(k))
    .sort();
  for (const hf of headerFiles) {
    const xml = await zip.files[hf].async('string');
    const rendered = renderDocumentPartXml(xml, imageDataByRelId);
    if (rendered) parts.push(`<div style="opacity:0.85;border-bottom:1px solid #f1f5f9;margin-bottom:8px;padding-bottom:4px;">${rendered}</div>`);
  }

  const docFile = zip.files['word/document.xml'];
  if (docFile) {
    const docXml = await docFile.async('string');
    parts.push(renderDocumentPartXml(docXml, imageDataByRelId));
  }

  const footerFiles = Object.keys(zip.files)
    .filter((k) => /^word\/footer\d*\.xml$/i.test(k))
    .sort();
  for (const ff of footerFiles) {
    const xml = await zip.files[ff].async('string');
    const rendered = renderDocumentPartXml(xml, imageDataByRelId);
    if (rendered) parts.push(`<div style="opacity:0.8;border-top:1px solid #f1f5f9;margin-top:8px;padding-top:4px;">${rendered}</div>`);
  }

  return `<div style="font-family:Calibri,Arial,sans-serif;color:#0f172a;font-size:13px;">${parts.join('\n')}</div>`;
}
