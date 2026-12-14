import { NextRequest, NextResponse } from 'next/server';
import { getFiles, addFile, getStorageStats } from '@/lib/db';
import { getMediaTypeFromMime, sanitizeFilename } from '@/lib/utils';
import { saveFileLocally } from '@/lib/storage';
import { getAuthenticatedUser } from '@/lib/auth';
import { MediaFile } from '@/lib/types';

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized. Please log in.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const folderId = searchParams.get('folderId');
    const mediaType = searchParams.get('type') || undefined;
    const isFavorite = searchParams.get('favorite') === 'true' ? true : undefined;
    const isTrash = searchParams.get('trash') === 'true' ? true : false;
    const search = searchParams.get('search') || undefined;

    const files = await getFiles(user.id, {
      folderId: folderId === 'all' || folderId === undefined ? undefined : folderId === 'root' ? null : folderId,
      mediaType,
      isFavorite,
      isTrash,
      search,
    });

    const stats = await getStorageStats(user.id);

    return NextResponse.json({ files, stats, user });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized. Please log in.' }, { status: 401 });
    }

    const contentType = request.headers.get('content-type') || '';

    // If client is registering a file that was uploaded directly via S3 Presigned URL
    if (contentType.includes('application/json')) {
      const body = await request.json();
      const { name, originalName, size, mimeType, url, s3Key, folderId, metadata } = body;

      // Only accept objects from this user's own folder, otherwise someone could
      // register another user's file and then delete it
      if (typeof s3Key !== 'string' || !s3Key.startsWith(`uploads/${user.id}/`)) {
        return NextResponse.json({ error: 'Invalid storage key' }, { status: 400 });
      }

      const newFile: MediaFile = {
        id: 'file-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
        userId: user.id,
        name: name || originalName,
        originalName,
        size,
        mimeType,
        mediaType: getMediaTypeFromMime(mimeType, originalName),
        url,
        s3Key,
        folderId: folderId || null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        isFavorite: false,
        isTrash: false,
        storageProvider: 's3',
        metadata,
      };

      await addFile(newFile);
      return NextResponse.json({ file: newFile, success: true });
    }

    // Direct multipart form upload (server-side processing & local storage fallback)
    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const folderId = (formData.get('folderId') as string) || null;

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 });
    }

    // Vercel rejects request bodies over 4.5 MB
    if (process.env.VERCEL && file.size > 4 * 1024 * 1024) {
      return NextResponse.json({ error: 'Files over 4 MB need cloud storage (R2 or S3)' }, { status: 413 });
    }

    const originalName = file.name;
    const cleanName = sanitizeFilename(originalName);
    const uniqueFilename = `${user.id}_${Date.now()}_${cleanName}`;
    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const saved = await saveFileLocally(buffer, uniqueFilename);
    const newFile: MediaFile = {
      id: 'file-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
      userId: user.id,
      name: originalName,
      originalName,
      size: file.size,
      mimeType: file.type || 'application/octet-stream',
      mediaType: getMediaTypeFromMime(file.type || '', originalName),
      url: saved.url,
      s3Key: saved.key,
      folderId: folderId === 'root' ? null : folderId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      isFavorite: false,
      isTrash: false,
      storageProvider: 'local', // saved by this server, not in the cloud bucket
    };

    await addFile(newFile);
    return NextResponse.json({ file: newFile, success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
