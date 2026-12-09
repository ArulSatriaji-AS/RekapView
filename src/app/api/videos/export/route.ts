import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { initDb } from '@/lib/db';
import {
  ExportVideoPayload,
  isSafeHttpUrl,
  isValidPlatform,
} from '@/lib/rekap-utils';

export const dynamic = 'force-dynamic';

async function buildExcelBuffer(videos: ExportVideoPayload[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'RekapView';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Rekap Views', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Tanggal', key: 'date', width: 14 },
    { header: 'Platform', key: 'platform', width: 13 },
    { header: 'Link', key: 'url', width: 42 },
    { header: 'Talent', key: 'talent', width: 20 },
    { header: 'View', key: 'views', width: 16 },
    { header: 'Topik/Caption', key: 'caption', width: 46 },
    { header: 'Status', key: 'status', width: 13 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0B162C' },
    };
    cell.font = {
      bold: true,
      color: { argb: 'FFFFFFFF' },
      size: 11,
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  let totalViews = 0;

  videos.forEach((video, index) => {
    const safeViews = Number.isFinite(video.views) ? Math.max(0, Math.round(video.views)) : 0;
    totalViews += safeViews;

    const row = sheet.addRow({
      no: index + 1,
      date: video.date,
      platform: video.platform,
      url: video.url,
      talent: video.talent || '-',
      views: safeViews,
      caption: video.caption || '-',
      status: video.status || 'Tayang',
    });

    row.height = 22;
    row.getCell('no').alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell('date').alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell('platform').alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell('status').alignment = { vertical: 'middle', horizontal: 'center' };

    const linkCell = row.getCell('url');
    if (isSafeHttpUrl(video.url)) {
      linkCell.value = { text: video.url, hyperlink: video.url };
      linkCell.font = { color: { argb: 'FF1F54DE' }, underline: true };
    }
    linkCell.alignment = { vertical: 'middle', horizontal: 'left' };

    const viewCell = row.getCell('views');
    viewCell.numFmt = '#,##0';
    viewCell.alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell('talent').alignment = { vertical: 'middle', horizontal: 'left' };
    row.getCell('caption').alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  });

  // Summary row at the bottom
  const totalRow = sheet.addRow({
    no: '',
    date: '',
    platform: '',
    url: '',
    talent: 'Total Views',
    views: totalViews,
    caption: '',
    status: '',
  });
  totalRow.height = 26;
  totalRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF4F6FA' },
    };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF0B162C' } },
      bottom: { style: 'medium', color: { argb: 'FF0B162C' } },
    };
  });
  const totalLabelCell = totalRow.getCell('talent');
  totalLabelCell.font = { bold: true, color: { argb: 'FF0B162C' }, size: 11 };
  totalLabelCell.alignment = { vertical: 'middle', horizontal: 'right' };

  const totalValueCell = totalRow.getCell('views');
  totalValueCell.numFmt = '#,##0';
  totalValueCell.font = { bold: true, color: { argb: 'FF1F54DE' }, size: 11 };
  totalValueCell.alignment = { vertical: 'middle', horizontal: 'right' };

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      videos?: ExportVideoPayload[];
      format?: 'json' | 'xlsx';
    };

    const rawVideos = Array.isArray(body.videos) ? body.videos : [];
    if (rawVideos.length === 0) {
      return NextResponse.json(
        { error: 'Pilih minimal satu video untuk diekspor.' },
        { status: 400 }
      );
    }

    const sanitizedVideos: ExportVideoPayload[] = [];
    for (const item of rawVideos) {
      if (
        !item ||
        typeof item.video_id !== 'string' ||
        !item.video_id.trim() ||
        !isValidPlatform(item.platform) ||
        !isSafeHttpUrl(item.url)
      ) {
        return NextResponse.json(
          { error: 'Terdapat data video yang tidak valid pada daftar pilihan.' },
          { status: 400 }
        );
      }

      sanitizedVideos.push({
        video_id: item.video_id.trim(),
        platform: item.platform,
        date: typeof item.date === 'string' && item.date.trim() ? item.date.trim() : new Date().toISOString().slice(0, 10),
        url: item.url.trim(),
        talent: typeof item.talent === 'string' ? item.talent.trim() : '',
        views: Number.isFinite(Number(item.views)) ? Math.max(0, Math.round(Number(item.views))) : 0,
        caption: typeof item.caption === 'string' ? item.caption.trim() : '',
        status: item.status === 'Selesai' ? 'Selesai' : 'Tayang',
      });
    }

    const db = await initDb();

    // Save all exported videos into reported_videos to permanently prevent duplicates
    for (const v of sanitizedVideos) {
      await db.execute({
        sql: `INSERT INTO reported_videos (video_id, platform, url, talent, views, caption, status)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(video_id) DO NOTHING`,
        args: [v.video_id, v.platform, v.url, v.talent, v.views, v.caption, v.status],
      });
    }

    const lockedVideoIds = sanitizedVideos.map((v) => v.video_id);

    if (body.format === 'xlsx') {
      const buffer = await buildExcelBuffer(sanitizedVideos);
      const today = new Date().toISOString().slice(0, 10);
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          'Content-Type':
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="RekapView-${today}.xlsx"`,
          'X-Locked-Video-Ids': JSON.stringify(lockedVideoIds),
        },
      });
    }

    return NextResponse.json({
      success: true,
      lockedVideoIds,
    });
  } catch {
    return NextResponse.json(
      { error: 'Gagal menyimpan atau mengekspor data video.' },
      { status: 500 }
    );
  }
}
