import { GridFSBucket } from 'mongodb';
import { getDb } from './db-mongo';

// Uploaded files are kept in MongoDB (GridFS) because Vercel's disk is temporary
async function bucket() {
  return new GridFSBucket(await getDb(), { bucketName: 'uploads' });
}

export async function saveUpload(buffer: Buffer, filename: string): Promise<void> {
  const stream = (await bucket()).openUploadStream(filename);
  await new Promise<void>((resolve, reject) => {
    stream.once('finish', () => resolve());
    stream.once('error', reject);
    stream.end(buffer);
  });
}

export async function findUpload(filename: string) {
  const [file] = await (await bucket()).find({ filename }).limit(1).toArray();
  return file ?? null;
}

// start and end are inclusive byte positions
export async function openUpload(filename: string, start: number, end: number) {
  return (await bucket()).openDownloadStreamByName(filename, { start, end: end + 1 });
}

export async function deleteUpload(filename: string): Promise<void> {
  const files = await bucket();
  const file = await findUpload(filename);
  if (file) await files.delete(file._id);
}
