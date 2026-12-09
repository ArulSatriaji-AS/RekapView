'use client';

import jsPDF from 'jspdf';
import {
  ExportVideoPayload,
  formatViews,
  isSafeHttpUrl,
} from './rekap-utils';

async function loadLogoPngDataUrl(): Promise<{
  dataUrl: string;
  width: number;
  height: number;
} | null> {
  if (typeof window === 'undefined') return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 320;
        canvas.height = img.naturalHeight || 256;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0);
        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          width: canvas.width,
          height: canvas.height,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = '/logo.png';
  });
}

export async function generateRekapPdf(videos: ExportVideoPayload[]): Promise<void> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 14;
  const maxX = pageWidth - marginX;
  const bottomLimit = pageHeight - 18;
  const headerY = 14;

  // Top Header: Logo horizontally aligned with "RekapView" + Print date on right
  const logo = await loadLogoPngDataUrl();

  if (logo) {
    const logoH = 10;
    const logoW = (logo.width / logo.height) * logoH;
    doc.addImage(logo.dataUrl, 'PNG', marginX, headerY, logoW, logoH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    const textX = marginX + logoW + 3;
    const textY = headerY + 7.2;

    doc.setTextColor('#0B162C');
    doc.text('Rekap', textX, textY);
    const rekapWidth = doc.getTextWidth('Rekap');

    doc.setTextColor('#1F54DE');
    doc.text('View', textX + rekapWidth, textY);
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor('#0B162C');
    doc.text('Rekap', marginX, headerY + 7.2);
    const rekapWidth = doc.getTextWidth('Rekap');
    doc.setTextColor('#1F54DE');
    doc.text('View', marginX + rekapWidth, headerY + 7.2);
  }

  const today = new Date().toISOString().slice(0, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor('#475569');
  doc.text(`Dicetak: ${today}`, maxX, headerY + 7.2, {
    align: 'right',
  });

  doc.setDrawColor('#D1D9E6');
  doc.setLineWidth(0.35);
  doc.line(marginX, headerY + 14, maxX, headerY + 14);

  let y = headerY + 23;
  const lineHeight = 6.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);

  for (let idx = 0; idx < videos.length; idx += 1) {
    const video = videos[idx];
    const numberPrefix = `${idx + 1}. `;
    const viewsSuffix = ` (${formatViews(video.views)})`;
    const displayUrl = video.url || '-';
    const safeUrl = isSafeHttpUrl(video.url) ? video.url : '';

    const prefixWidth = doc.getTextWidth(numberPrefix);
    const suffixWidth = doc.getTextWidth(viewsSuffix);
    const urlWidth = doc.getTextWidth(displayUrl);
    const availableUrlWidth = maxX - (marginX + prefixWidth);

    if (y > bottomLimit) {
      doc.addPage();
      y = 20;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10.5);
    }

    // Number prefix in dark navy
    doc.setTextColor('#0B162C');
    doc.text(numberPrefix, marginX, y);

    if (marginX + prefixWidth + urlWidth + suffixWidth <= maxX) {
      const urlX = marginX + prefixWidth;
      doc.setTextColor('#1F54DE');
      if (safeUrl) {
        doc.textWithLink(displayUrl, urlX, y, { url: safeUrl });
      } else {
        doc.text(displayUrl, urlX, y);
      }

      doc.setTextColor('#0B162C');
      doc.text(viewsSuffix, urlX + urlWidth, y);
      y += lineHeight;
    } else {
      // Wrap very long URLs across multiple lines while keeping clickable links
      const urlX = marginX + prefixWidth;
      const wrappedLines = doc.splitTextToSize(displayUrl, Math.max(40, availableUrlWidth)) as string[];

      for (let lineIdx = 0; lineIdx < wrappedLines.length; lineIdx += 1) {
        if (y > bottomLimit) {
          doc.addPage();
          y = 20;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(10.5);
        }

        const segment = wrappedLines[lineIdx];
        doc.setTextColor('#1F54DE');
        if (safeUrl) {
          doc.textWithLink(segment, urlX, y, { url: safeUrl });
        } else {
          doc.text(segment, urlX, y);
        }

        const isLastSegment = lineIdx === wrappedLines.length - 1;
        if (isLastSegment) {
          const segmentWidth = doc.getTextWidth(segment);
          if (urlX + segmentWidth + suffixWidth <= maxX) {
            doc.setTextColor('#0B162C');
            doc.text(viewsSuffix, urlX + segmentWidth, y);
            y += lineHeight;
          } else {
            y += lineHeight;
            if (y > bottomLimit) {
              doc.addPage();
              y = 20;
            }
            doc.setTextColor('#0B162C');
            doc.text(viewsSuffix.trim(), urlX, y);
            y += lineHeight;
          }
        } else {
          y += lineHeight;
        }
      }
    }
  }

  // Footer Summary: blank spacing + Total Video & Total Views in bold
  const totalViews = videos.reduce(
    (sum, item) =>
      sum + (Number.isFinite(item.views) ? Math.max(0, Math.round(item.views)) : 0),
    0
  );

  y += 5;
  if (y + 14 > pageHeight - 14) {
    doc.addPage();
    y = 22;
  }

  doc.setDrawColor('#D1D9E6');
  doc.setLineWidth(0.35);
  doc.line(marginX, y - 2.5, maxX, y - 2.5);

  y += 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor('#0B162C');
  doc.text(`Total Video: ${videos.length}`, marginX, y);

  y += 6.5;
  doc.text(`Total Views: ${formatViews(totalViews)}`, marginX, y);

  doc.save(`RekapView-${today}.pdf`);
}
