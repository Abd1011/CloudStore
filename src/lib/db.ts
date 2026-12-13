import * as fileDb from './db-file';
import * as mongoDb from './db-mongo';

// MongoDB when MONGODB_URI is set; otherwise the local JSON file (fine for development,
// but on Vercel that file lives in temporary storage and is wiped on restarts).
const useMongo = !!process.env.MONGODB_URI;

export async function getUserByEmail(...args: Parameters<typeof fileDb.getUserByEmail>) {
  return useMongo ? mongoDb.getUserByEmail(...args) : fileDb.getUserByEmail(...args);
}

export async function getUserById(...args: Parameters<typeof fileDb.getUserById>) {
  return useMongo ? mongoDb.getUserById(...args) : fileDb.getUserById(...args);
}

export async function createUser(...args: Parameters<typeof fileDb.createUser>) {
  return useMongo ? mongoDb.createUser(...args) : fileDb.createUser(...args);
}

export async function getFiles(...args: Parameters<typeof fileDb.getFiles>) {
  return useMongo ? mongoDb.getFiles(...args) : fileDb.getFiles(...args);
}

export async function getFileById(...args: Parameters<typeof fileDb.getFileById>) {
  return useMongo ? mongoDb.getFileById(...args) : fileDb.getFileById(...args);
}

export async function addFile(...args: Parameters<typeof fileDb.addFile>) {
  return useMongo ? mongoDb.addFile(...args) : fileDb.addFile(...args);
}

export async function updateFile(...args: Parameters<typeof fileDb.updateFile>) {
  return useMongo ? mongoDb.updateFile(...args) : fileDb.updateFile(...args);
}

export async function deleteFile(...args: Parameters<typeof fileDb.deleteFile>) {
  return useMongo ? mongoDb.deleteFile(...args) : fileDb.deleteFile(...args);
}

export async function emptyTrash(...args: Parameters<typeof fileDb.emptyTrash>) {
  return useMongo ? mongoDb.emptyTrash(...args) : fileDb.emptyTrash(...args);
}

export async function getFolders(...args: Parameters<typeof fileDb.getFolders>) {
  return useMongo ? mongoDb.getFolders(...args) : fileDb.getFolders(...args);
}

export async function getFolderById(...args: Parameters<typeof fileDb.getFolderById>) {
  return useMongo ? mongoDb.getFolderById(...args) : fileDb.getFolderById(...args);
}

export async function addFolder(...args: Parameters<typeof fileDb.addFolder>) {
  return useMongo ? mongoDb.addFolder(...args) : fileDb.addFolder(...args);
}

export async function deleteFolder(...args: Parameters<typeof fileDb.deleteFolder>) {
  return useMongo ? mongoDb.deleteFolder(...args) : fileDb.deleteFolder(...args);
}

export async function createShareLink(...args: Parameters<typeof fileDb.createShareLink>) {
  return useMongo ? mongoDb.createShareLink(...args) : fileDb.createShareLink(...args);
}

export async function getShareByToken(...args: Parameters<typeof fileDb.getShareByToken>) {
  return useMongo ? mongoDb.getShareByToken(...args) : fileDb.getShareByToken(...args);
}

export async function incrementDownloadCount(...args: Parameters<typeof fileDb.incrementDownloadCount>) {
  return useMongo ? mongoDb.incrementDownloadCount(...args) : fileDb.incrementDownloadCount(...args);
}

export async function getStorageStats(...args: Parameters<typeof fileDb.getStorageStats>) {
  return useMongo ? mongoDb.getStorageStats(...args) : fileDb.getStorageStats(...args);
}
