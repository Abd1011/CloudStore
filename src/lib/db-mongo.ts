import { MongoClient, Db } from 'mongodb';
import { MediaFile, Folder, ShareLink, StorageStats, User } from './types';
import { buildSeedData } from './db-file';

// Reuse one connection across hot reloads and warm serverless invocations
const globalForMongo = globalThis as unknown as { cloudstoreDb?: Promise<Db> };

async function connect(): Promise<Db> {
  const client = new MongoClient(process.env.MONGODB_URI as string);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || 'cloudstore');

  await Promise.all([
    db.collection('users').createIndex({ email: 1 }, { unique: true }),
    db.collection('files').createIndex({ userId: 1 }),
    db.collection('folders').createIndex({ userId: 1 }),
    db.collection('shares').createIndex({ token: 1 }, { unique: true }),
  ]);
  await seedDemoData(db);
  return db;
}

// Creates the demo account and its sample files the first time only
async function seedDemoData(db: Db) {
  const seed = buildSeedData();
  const demo = seed.users[0];
  if (await db.collection('users').findOne({ email: demo.email })) return;

  const insert = async (name: string, docs: { id: string }[]) => {
    await db.collection<{ _id: string }>(name).bulkWrite(
      docs.map(doc => ({
        updateOne: { filter: { _id: doc.id }, update: { $setOnInsert: doc }, upsert: true },
      }))
    );
  };

  await insert('files', seed.files);
  await insert('folders', seed.folders);
  await insert('shares', seed.shares);
  await insert('users', seed.users); // last, so an interrupted seed is retried
}

export function getDb(): Promise<Db> {
  if (!globalForMongo.cloudstoreDb) {
    globalForMongo.cloudstoreDb = connect().catch(err => {
      globalForMongo.cloudstoreDb = undefined; // retry on the next request
      throw err;
    });
  }
  return globalForMongo.cloudstoreDb;
}

const col = async <T extends object>(name: string) => (await getDb()).collection<T>(name);
const users = () => col<User>('users');
const files = () => col<MediaFile>('files');
const folders = () => col<Folder>('folders');
const shares = () => col<ShareLink>('shares');

const noId = { projection: { _id: 0 } };

// ================= USERS =================

export async function getUserByEmail(email: string): Promise<User | null> {
  return (await users()).findOne({ email: email.toLowerCase().trim() }, noId);
}

export async function getUserById(id: string): Promise<User | null> {
  return (await users()).findOne({ id: String(id) }, noId);
}

export async function createUser(userData: {
  name: string;
  email: string;
  passwordHash: string;
  avatar?: string;
  storageQuota?: number;
}): Promise<User> {
  const newUser: User = {
    id: 'user-' + crypto.randomUUID(),
    name: userData.name.trim(),
    email: userData.email.toLowerCase().trim(),
    passwordHash: userData.passwordHash,
    createdAt: new Date().toISOString(),
    storageQuota: userData.storageQuota || 50 * 1024 * 1024 * 1024,
    ...(userData.avatar ? { avatar: userData.avatar } : {}),
  };
  await (await users()).insertOne({ ...newUser });
  return newUser;
}

// ================= FILES =================

export async function getFiles(
  userId: string,
  filters?: {
    folderId?: string | null;
    mediaType?: string;
    isFavorite?: boolean;
    isTrash?: boolean;
    search?: string;
  }
): Promise<MediaFile[]> {
  const query: Record<string, unknown> = { userId, isTrash: filters?.isTrash ?? false };
  if (filters?.folderId !== undefined) query.folderId = filters.folderId;
  if (filters?.mediaType && filters.mediaType !== 'all') query.mediaType = filters.mediaType;
  if (filters?.isFavorite) query.isFavorite = true;

  let result: MediaFile[] = await (await files()).find(query, noId).sort({ createdAt: -1 }).toArray();

  if (filters?.search) {
    const term = filters.search.toLowerCase();
    result = result.filter(
      f =>
        f.name.toLowerCase().includes(term) ||
        f.originalName.toLowerCase().includes(term) ||
        f.metadata?.tags?.some(t => t.toLowerCase().includes(term))
    );
  }
  return result;
}

export async function getFileById(id: string, userId?: string): Promise<MediaFile | null> {
  const query = userId ? { id: String(id), userId } : { id: String(id) };
  return (await files()).findOne(query, noId);
}

export async function addFile(file: MediaFile): Promise<MediaFile> {
  await (await files()).insertOne({ ...file });
  return file;
}

export async function updateFile(
  id: string,
  userId: string,
  updates: Partial<MediaFile>
): Promise<MediaFile | null> {
  return (await files()).findOneAndUpdate(
    { id: String(id), userId },
    { $set: { ...updates, updatedAt: new Date().toISOString() } },
    { returnDocument: 'after', ...noId }
  );
}

export async function deleteFile(id: string, userId: string, permanent: boolean = false): Promise<boolean> {
  const file = await getFileById(id, userId);
  if (!file) return false;

  if (!permanent && !file.isTrash) {
    await updateFile(file.id, userId, { isTrash: true });
  } else {
    await (await files()).deleteOne({ id: file.id, userId });
    await (await shares()).deleteMany({ fileId: file.id });
  }
  return true;
}

export async function emptyTrash(userId: string): Promise<number> {
  const result = await (await files()).deleteMany({ userId, isTrash: true });
  return result.deletedCount;
}

// ================= FOLDERS =================

export async function getFolders(userId: string, parentId?: string | null): Promise<Folder[]> {
  const query = parentId !== undefined ? { userId, parentId } : { userId };
  return (await folders()).find(query, noId).sort({ createdAt: 1 }).toArray();
}

export async function getFolderById(id: string, userId: string): Promise<Folder | null> {
  return (await folders()).findOne({ id: String(id), userId }, noId);
}

export async function addFolder(folder: Folder): Promise<Folder> {
  await (await folders()).insertOne({ ...folder });
  return folder;
}

export async function deleteFolder(id: string, userId: string): Promise<boolean> {
  const result = await (await folders()).deleteOne({ id: String(id), userId });
  if (!result.deletedCount) return false;

  // Move the files that were inside back to root
  await (await files()).updateMany({ userId, folderId: String(id) }, { $set: { folderId: null } });
  return true;
}

// ================= SHARES =================

export async function createShareLink(data: {
  userId: string;
  fileId: string;
  expiresInHours?: number | null;
  allowDownload?: boolean;
  password?: string;
}): Promise<ShareLink> {
  const now = new Date();
  const share: ShareLink = {
    id: 'share-' + crypto.randomUUID(),
    userId: data.userId,
    token: 'cs_' + crypto.randomUUID().replace(/-/g, ''),
    fileId: data.fileId,
    createdAt: now.toISOString(),
    expiresAt: data.expiresInHours
      ? new Date(now.getTime() + data.expiresInHours * 3600000).toISOString()
      : null,
    allowDownload: data.allowDownload ?? true,
    requirePassword: !!data.password,
    ...(data.password ? { password: data.password } : {}),
    viewsCount: 0,
    downloadsCount: 0,
  };
  await (await shares()).insertOne({ ...share });
  return share;
}

export async function getShareByToken(token: string): Promise<{ share: ShareLink; file: MediaFile } | null> {
  const share = await (await shares()).findOne({ token: String(token) }, noId);
  if (!share) return null;
  if (share.expiresAt && new Date(share.expiresAt) < new Date()) return null;

  const file = await (await files()).findOne({ id: share.fileId, isTrash: false }, noId);
  if (!file) return null;

  await (await shares()).updateOne({ token: share.token }, { $inc: { viewsCount: 1 } });
  return { share: { ...share, viewsCount: share.viewsCount + 1 }, file };
}

export async function incrementDownloadCount(token: string): Promise<void> {
  await (await shares()).updateOne({ token: String(token) }, { $inc: { downloadsCount: 1 } });
}

// ================= STORAGE STATS =================

export async function getStorageStats(userId: string): Promise<StorageStats> {
  const user = await getUserById(userId);
  const activeFiles = await getFiles(userId);

  const stats: StorageStats = {
    usedBytes: 0,
    totalBytes: user?.storageQuota || 50 * 1024 * 1024 * 1024,
    fileCount: activeFiles.length,
    byType: {
      image: { bytes: 0, count: 0 },
      video: { bytes: 0, count: 0 },
      audio: { bytes: 0, count: 0 },
      document: { bytes: 0, count: 0 },
      other: { bytes: 0, count: 0 },
    },
  };

  activeFiles.forEach(file => {
    stats.usedBytes += file.size;
    const type = file.mediaType in stats.byType ? file.mediaType : 'other';
    stats.byType[type].bytes += file.size;
    stats.byType[type].count += 1;
  });

  return stats;
}
