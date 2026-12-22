import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/** Longest side and JPEG quality for proof photos (Q-13, D-21). */
const MAX_SIDE = 1600;
const QUALITY = 0.7;

function pendingDirectory(): Directory {
  const directory = new Directory(Paths.document, 'pending-photos');
  if (!directory.exists) directory.create({ intermediates: true });
  return directory;
}

/**
 * Compresses a captured photo and keeps it in the app's documents folder until it is uploaded
 * (OFFLINE §6). The cache folder isn't used: the OS may clear it while the scan waits offline.
 */
export async function storePhoto(sourceUri: string, size: { width: number; height: number }, scanId: string): Promise<string> {
  const context = ImageManipulator.manipulate(sourceUri);
  const longest = Math.max(size.width, size.height);
  if (longest > MAX_SIDE) {
    context.resize(size.width >= size.height ? { width: MAX_SIDE, height: null } : { width: null, height: MAX_SIDE });
  }
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: QUALITY });

  const target = new File(pendingDirectory(), `${scanId}.jpg`);
  if (target.exists) target.delete();
  new File(saved.uri).move(target);
  return target.uri;
}

/** Deletes a local photo if it is still there. */
export function removePhoto(uri: string): Promise<void> {
  const file = new File(uri);
  if (file.exists) file.delete();
  return Promise.resolve();
}

/** True if the local photo file is still there. */
export function photoExists(uri: string): boolean {
  return new File(uri).exists;
}

/** The local photo as a Blob for a multipart upload (expo-file-system's File is a Blob, SDK 58). */
export function photoFile(uri: string): Blob {
  return new File(uri);
}
