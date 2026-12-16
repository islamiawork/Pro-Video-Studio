import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { EditorProject } from '../types/editor';

const COLLECTION = 'projects';

/** Recursively removes undefined fields so Firestore strict payload checks succeed */
function sanitizeForFirestore<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (val !== null && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out as T;
  }
  return val;
}

export interface CloudProjectSummary {
  id: string;
  name: string;
  resolutionWidth: number;
  resolutionHeight: number;
  fps: number;
  duration: number;
  updatedAtMs: number;
}

export async function saveProjectToCloud(project: EditorProject): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in with Google to save projects to the cloud.');
  if (!user.emailVerified) throw new Error('Verified email account required for cloud sync.');

  const safeId = project.id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const docRef = doc(db, COLLECTION, safeId);
  const path = `${COLLECTION}/${safeId}`;

  try {
    const existingSnap = await getDoc(docRef);
    const payloadBase = {
      name: project.name.trim().slice(0, 120) || 'Untitled Project',
      resolutionWidth: Math.min(7680, Math.max(240, Math.round(project.resolutionWidth))),
      resolutionHeight: Math.min(4320, Math.max(240, Math.round(project.resolutionHeight))),
      fps: Math.min(120, Math.max(12, Math.round(project.fps))),
      duration: Math.max(0, Number(project.duration.toFixed(3))),
      tracks: sanitizeForFirestore(project.tracks.slice(0, 20)),
      clips: sanitizeForFirestore(project.clips.slice(0, 500)),
      mediaRefs: sanitizeForFirestore(project.mediaRefs.slice(0, 200)),
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      await updateDoc(docRef, payloadBase);
    } else {
      await setDoc(docRef, {
        ...payloadBase,
        id: safeId,
        ownerId: user.uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listCloudProjects(): Promise<CloudProjectSummary[]> {
  const user = auth.currentUser;
  if (!user) return [];

  try {
    const q = query(
      collection(db, COLLECTION),
      where('ownerId', '==', user.uid),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const updatedTs = data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now();
      return {
        id: data.id || d.id,
        name: data.name || 'Untitled Project',
        resolutionWidth: data.resolutionWidth || 1920,
        resolutionHeight: data.resolutionHeight || 1080,
        fps: data.fps || 30,
        duration: data.duration || 0,
        updatedAtMs: updatedTs,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, COLLECTION);
  }
}

export async function loadProjectFromCloud(projectId: string): Promise<EditorProject | null> {
  const user = auth.currentUser;
  if (!user) return null;
  const path = `${COLLECTION}/${projectId}`;
  try {
    const snap = await getDoc(doc(db, COLLECTION, projectId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: data.id || snap.id,
      name: data.name || 'Cloud Project',
      resolutionWidth: data.resolutionWidth || 1920,
      resolutionHeight: data.resolutionHeight || 1080,
      fps: data.fps || 30,
      duration: data.duration || 30,
      tracks: Array.isArray(data.tracks) ? data.tracks : [],
      clips: Array.isArray(data.clips) ? data.clips : [],
      mediaRefs: Array.isArray(data.mediaRefs) ? data.mediaRefs : [],
      createdAt: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
      updatedAt: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function deleteCloudProject(projectId: string): Promise<void> {
  const path = `${COLLECTION}/${projectId}`;
  try {
    await deleteDoc(doc(db, COLLECTION, projectId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
