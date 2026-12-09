'use client';

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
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
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  // Top Header: Logo horizontally aligned with "RekapView"
  const logo = await loadLogoPngDataUrl();
  const startX = 14;
  const headerY = 12;

  if (logo) {
    const logoH = 10;
    const logoW = (logo.width / logo.height) * logoH;
    doc.addImage(logo.dataUrl, 'PNG', startX, headerY, logoW, logoH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    const textX = startX + logoW + 3;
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
    doc.text('Rekap', startX, headerY + 7);
    const rekapWidth = doc.getTextWidth('Rekap');
    doc.setTextColor('#1F54DE');
    doc.text('View', startX + rekapWidth, headerY + 7);
  }

  const today = new Date().toISOString().slice(0, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor('#475569');
  doc.text(`Laporan Rekapitulasi Views · Dicetak ${today}`, 283, headerY + 7, {
    align: 'right',
  });

  const totalViews = videos.reduce(
    (sum, item) => sum + (Number.isFinite(item.views) ? Math.max(0, Math.round(item.views)) : 0),
    0
  );

  const bodyRows = videos.map((v, idx) => [
    String(idx + 1),
    v.date,
    v.platform,
    v.url,
    v.talent || '-',
    formatViews(v.views),
    v.caption || '-',
    v.status || 'Tayang',
  ]);

  // Append bottom Total Views summary row
  bodyRows.push([
    '',
    '',
    '',
    '',
    'Total Views',
    formatViews(totalViews),
    '',
    '',
  ]);

  autoTable(doc, {
    startY: 28,
    head: [
      ['No', 'Tanggal', 'Platform', 'Link', 'Talent', 'View', 'Topik/Caption', 'Status'],
    ],
    body: bodyRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      textColor: '#0B162C',
      cellPadding: 3,
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [11, 22, 44], // #0B162C
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 23, halign: 'center' },
      2: { cellWidth: 22, halign: 'center' },
      3: { cellWidth: 54, textColor: [31, 84, 222] },
      4: { cellWidth: 30 },
      5: { cellWidth: 25, halign: 'right' },
      6: { cellWidth: 76 },
      7: { cellWidth: 23, halign: 'center' },
    },
    didParseCell(data) {
      const isSummaryRow = data.section === 'body' && data.row.index === bodyRows.length - 1;
      if (isSummaryRow) {
        data.cell.styles.fillColor = [244, 246, 250];
        data.cell.styles.fontStyle = 'bold';
        if (data.column.index === 4) {
          data.cell.styles.halign = 'right';
          data.cell.styles.textColor = [11, 22, 44];
        }
        if (data.column.index === 5) {
          data.cell.styles.textColor = [31, 84, 222];
        }
      }
    },
    didDrawCell(data) {
      // Make Link cells clickable in PDF
      if (
        data.section === 'body' &&
        data.column.index === 3 &&
        data.row.index < videos.length
      ) {
        const video = videos[data.row.index];
        if (video && isSafeHttpUrl(video.url)) {
          doc.link(data.cell.x, data.cell.y, data.cell.width, data.cell.height, {
            url: video.url,
          });
        }
      }
    },
  });

  doc.save(`RekapView-${today}.pdf`);
}
