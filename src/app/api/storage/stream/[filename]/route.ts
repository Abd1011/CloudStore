import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { findUpload, openUpload } from '@/lib/uploads-mongo';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename } = await params;
    const safeFilename = path.basename(filename);
    const useMongo = !!process.env.MONGODB_URI;
    const filePath = path.join(process.env.VERCEL ? require('os').tmpdir() : process.cwd(), 'uploads', safeFilename);

    let fileSize: number;
    if (useMongo) {
      const stored = await findUpload(safeFilename);
      if (!stored) {
        return new NextResponse('File not found', { status: 404 });
      }
      fileSize = stored.length;
    } else {
      if (!fs.existsSync(filePath)) {
        return new NextResponse('File not found', { status: 404 });
      }
      fileSize = fs.statSync(filePath).size;
    }
    const range = request.headers.get('range');

    // Opens the bytes from start to end (inclusive) from whichever store holds the file
    const openStream = async (start: number, end: number) => {
      const source = useMongo
        ? await openUpload(safeFilename, start, end)
        : fs.createReadStream(filePath, { start, end });
      return Readable.toWeb(source) as ReadableStream;
    };

    const ext = path.extname(safeFilename).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.ogg': 'audio/ogg',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.pdf': 'application/pdf',
    };
    const contentType = mimeMap[ext] || 'application/octet-stream';

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10) || 0;
      const end = Math.min(parts[1] ? parseInt(parts[1], 10) : fileSize - 1, fileSize - 1);
      if (start > end) {
        return new NextResponse(null, { status: 416, headers: { 'Content-Range': `bytes */${fileSize}` } });
      }

      return new NextResponse(await openStream(start, end), {
        status: 206,
        headers: {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': (end - start + 1).toString(),
          'Content-Type': contentType,
        },
      });
    }

    return new NextResponse(fileSize ? await openStream(0, fileSize - 1) : null, {
      headers: {
        'Content-Length': fileSize.toString(),
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return new NextResponse(message, { status: 500 });
  }
}
