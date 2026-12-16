import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { NormalizedSalaryInfo } from './currency';

export type TrackedJobStatus =
  | 'Saved'
  | 'Needs Action'
  | 'Applied'
  | 'Failed'
  | 'Interview'
  | 'Accepted'
  | 'Offer'
  | 'Rejected';

export interface SavedTrackedJob {
  id: string;
  externalId?: string;
  title: string;
  company: string;
  location: string;
  workMode: string;
  jobType: string;
  salary?: string;
  salaryCurrency?: string;
  salaryInr?: NormalizedSalaryInfo;
  sourceName: string;
  sourceUrl: string;
  requiresFollowAttribution?: boolean;
  status: TrackedJobStatus;
  notes?: string;
  resumeUsedLabel?: string;
  resumeUsedType?: 'original' | 'created';
  originalFileId?: string;
  originalFileName?: string;
  failureReason?: string;
  matchScore?: number;
  appliedAt?: string;
  savedAt: string;
  updatedAt: string;
}

export type ResumeTemplateId =
  | 'classic-ats'
  | 'clean-executive'
  | 'modern-split'
  | 'editorial-serif'
  | 'compact-impact';

export type ResumeFontId = 'inter' | 'calibri' | 'georgia' | 'mono';

export type ResumeSectionKey =
  | 'summary'
  | 'experience'
  | 'skills'
  | 'education'
  | 'projects'
  | 'certifications';

export interface ResumeBuilderExperience {
  id: string;
  company: string;
  role: string;
  location: string;
  startDate: string;
  endDate: string;
  current: boolean;
  bullets: string[];
}

export interface ResumeBuilderEducation {
  id: string;
  institution: string;
  degree: string;
  field: string;
  year: string;
  grade?: string;
}

export interface ResumeBuilderProject {
  id: string;
  name: string;
  techStack: string;
  link?: string;
  bullets: string[];
}

export interface ResumeCustomSection {
  id: string;
  heading: string;
  items: string[];
}

export interface OriginalUploadedResumeMeta {
  fileId: string;
  fileName: string;
  fileType: 'pdf' | 'docx' | 'jpg' | 'png';
  mimeType: string;
  byteSize: number;
  sha256: string;
  uploadedAt: string;
}

export interface ResumeBuilderData {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  website?: string;
  linkedin?: string;
  github?: string;
  summary: string;
  skills: string[];
  experience: ResumeBuilderExperience[];
  education: ResumeBuilderEducation[];
  projects: ResumeBuilderProject[];
  certifications: string[];
  customSections?: ResumeCustomSection[];
  sectionOrderPreserved?: string[];
}

export interface ResumeBuilderDesign {
  templateId: ResumeTemplateId;
  accentColor: string;
  fontId: ResumeFontId;
  sectionOrder: ResumeSectionKey[];
  density?: 'compact' | 'balanced' | 'airy';
  hiddenSections?: ResumeSectionKey[];
}

export interface CoverLetterDraft {
  recipientName: string;
  companyName: string;
  targetRole: string;
  body: string;
}

export interface ResumeBuilderVersionRecord {
  id: string;
  label: string;
  targetRole: string;
  resume: ResumeBuilderData;
  design: ResumeBuilderDesign;
  coverLetter: CoverLetterDraft;
  targetJobDescription?: string;
  originalFile?: OriginalUploadedResumeMeta;
  updatedAt: string;
  createdAt: string;
}

interface StoredOriginalUploadRecord extends OriginalUploadedResumeMeta {
  relPath: string;
}

interface UserToolsStoreShape {
  savedJobsByUser: Record<string, SavedTrackedJob[]>;
  resumeVersionsByUser: Record<string, ResumeBuilderVersionRecord[]>;
  originalUploadsByUser?: Record<string, Record<string, StoredOriginalUploadRecord>>;
}

const DATA_DIR = process.env.VERCEL ? path.join('/tmp', 'data') : path.join(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'user-tools-store.json');

let memoryStore: UserToolsStoreShape | null = null;

function ensureStoreLoaded(): UserToolsStoreShape {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      memoryStore = {
        savedJobsByUser: parsed.savedJobsByUser || {},
        resumeVersionsByUser: parsed.resumeVersionsByUser || {},
        originalUploadsByUser: parsed.originalUploadsByUser || {},
      };
      return memoryStore;
    }
  } catch (err) {
    console.warn('[userToolsStore] Read fallback to memory:', err);
  }

  if (!memoryStore) {
    memoryStore = {
      savedJobsByUser: {},
      resumeVersionsByUser: {},
    };
  }
  return memoryStore;
}

function persistStore(store: UserToolsStoreShape): void {
  memoryStore = store;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.warn('[userToolsStore] Write error:', err);
  }
}

export function getSavedJobsForUser(userId: string): SavedTrackedJob[] {
  const store = ensureStoreLoaded();
  return [...(store.savedJobsByUser[userId] || [])].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export function saveJobForUser(
  userId: string,
  input: Omit<SavedTrackedJob, 'id' | 'savedAt' | 'updatedAt'>
): SavedTrackedJob {
  const store = ensureStoreLoaded();
  const list = store.savedJobsByUser[userId] || [];

  const existing = list.find(
    (j) =>
      (input.externalId && j.externalId === input.externalId) ||
      (j.title.trim().toLowerCase() === input.title.trim().toLowerCase() &&
        j.company.trim().toLowerCase() === input.company.trim().toLowerCase()) ||
      j.sourceUrl === input.sourceUrl
  );

  const now = new Date().toISOString();
  if (existing) {
    existing.status = input.status || existing.status;
    existing.notes = input.notes ?? existing.notes;
    if (input.resumeUsedLabel !== undefined) existing.resumeUsedLabel = input.resumeUsedLabel;
    if (input.resumeUsedType !== undefined) existing.resumeUsedType = input.resumeUsedType;
    if (input.originalFileId !== undefined) existing.originalFileId = input.originalFileId;
    if (input.originalFileName !== undefined) existing.originalFileName = input.originalFileName;
    if (input.failureReason !== undefined) existing.failureReason = input.failureReason;
    if (input.matchScore !== undefined) existing.matchScore = input.matchScore;
    if (input.appliedAt !== undefined) existing.appliedAt = input.appliedAt;
    else if (input.status === 'Applied' && !existing.appliedAt) existing.appliedAt = now;
    existing.updatedAt = now;
    store.savedJobsByUser[userId] = list;
    persistStore(store);
    return existing;
  }

  const record: SavedTrackedJob = {
    ...input,
    appliedAt: input.appliedAt || (input.status === 'Applied' ? now : undefined),
    id: `fjob_${crypto.randomUUID().slice(0, 12)}`,
    savedAt: now,
    updatedAt: now,
  };
  store.savedJobsByUser[userId] = [record, ...list];
  persistStore(store);
  return record;
}

export function updateSavedJobForUser(
  userId: string,
  jobId: string,
  patch: {
    status?: TrackedJobStatus;
    notes?: string;
    failureReason?: string;
    appliedAt?: string;
    resumeUsedLabel?: string;
    resumeUsedType?: 'original' | 'created';
  }
): SavedTrackedJob | null {
  const store = ensureStoreLoaded();
  const list = store.savedJobsByUser[userId] || [];
  const item = list.find((j) => j.id === jobId);
  if (!item) return null;

  const now = new Date().toISOString();
  if (patch.status) {
    item.status = patch.status;
    if (patch.status === 'Applied' && !item.appliedAt) {
      item.appliedAt = patch.appliedAt || now;
    }
    if (patch.status !== 'Failed' && patch.failureReason === undefined) {
      item.failureReason = undefined;
    }
  }
  if (patch.notes !== undefined) item.notes = patch.notes;
  if (patch.failureReason !== undefined) item.failureReason = patch.failureReason;
  if (patch.resumeUsedLabel !== undefined) item.resumeUsedLabel = patch.resumeUsedLabel;
  if (patch.resumeUsedType !== undefined) item.resumeUsedType = patch.resumeUsedType;
  item.updatedAt = now;

  store.savedJobsByUser[userId] = list;
  persistStore(store);
  return item;
}

export function deleteSavedJobForUser(userId: string, jobId: string): boolean {
  const store = ensureStoreLoaded();
  const list = store.savedJobsByUser[userId] || [];
  const filtered = list.filter((j) => j.id !== jobId);
  if (filtered.length === list.length) return false;
  store.savedJobsByUser[userId] = filtered;
  persistStore(store);
  return true;
}

export function clearSavedJobsForUser(userId: string): void {
  const store = ensureStoreLoaded();
  delete store.savedJobsByUser[userId];
  persistStore(store);
}

export function getResumeVersionsForUser(userId: string): ResumeBuilderVersionRecord[] {
  const store = ensureStoreLoaded();
  return [...(store.resumeVersionsByUser[userId] || [])].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export function upsertResumeVersionForUser(
  userId: string,
  version: Omit<ResumeBuilderVersionRecord, 'createdAt' | 'updatedAt'> & {
    createdAt?: string;
  }
): ResumeBuilderVersionRecord {
  const store = ensureStoreLoaded();
  const list = store.resumeVersionsByUser[userId] || [];
  const now = new Date().toISOString();
  const idx = list.findIndex((v) => v.id === version.id);

  if (idx >= 0) {
    const updated: ResumeBuilderVersionRecord = {
      ...list[idx],
      ...version,
      createdAt: list[idx].createdAt,
      updatedAt: now,
    };
    list[idx] = updated;
    store.resumeVersionsByUser[userId] = list;
    persistStore(store);
    return updated;
  }

  const created: ResumeBuilderVersionRecord = {
    ...version,
    id: version.id || `rbv_${crypto.randomUUID().slice(0, 12)}`,
    createdAt: version.createdAt || now,
    updatedAt: now,
  };
  store.resumeVersionsByUser[userId] = [created, ...list];
  persistStore(store);
  return created;
}

export function activateResumeVersionForUser(userId: string, versionId: string): ResumeBuilderVersionRecord | null {
  const store = ensureStoreLoaded();
  const list = store.resumeVersionsByUser[userId] || [];
  const idx = list.findIndex((v) => v.id === versionId);
  if (idx < 0) return null;
  list[idx] = { ...list[idx], updatedAt: new Date().toISOString() };
  store.resumeVersionsByUser[userId] = list;
  persistStore(store);
  return list[idx];
}

export function deleteResumeVersionForUser(userId: string, versionId: string): boolean {
  const store = ensureStoreLoaded();
  const list = store.resumeVersionsByUser[userId] || [];
  const target = list.find((v) => v.id === versionId);
  const filtered = list.filter((v) => v.id !== versionId);
  if (filtered.length === list.length) return false;
  store.resumeVersionsByUser[userId] = filtered;
  persistStore(store);
  if (target?.originalFile?.fileId) {
    // Only delete underlying binary file if no other version still references the same fileId
    const stillReferenced = filtered.some((v) => v.originalFile?.fileId === target.originalFile!.fileId);
    if (!stillReferenced) {
      deletePrivateOriginalResumeFile(userId, target.originalFile.fileId);
    }
  }
  return true;
}

export function clearResumeVersionsForUser(userId: string): void {
  const store = ensureStoreLoaded();
  const list = store.resumeVersionsByUser[userId] || [];
  delete store.resumeVersionsByUser[userId];
  persistStore(store);
  for (const ver of list) {
    if (ver.originalFile?.fileId) {
      deletePrivateOriginalResumeFile(userId, ver.originalFile.fileId);
    }
  }
}

export function deleteUserToolsData(userId: string): void {
  const store = ensureStoreLoaded();
  const uploads = store.originalUploadsByUser?.[userId];
  delete store.savedJobsByUser[userId];
  delete store.resumeVersionsByUser[userId];
  if (store.originalUploadsByUser) {
    delete store.originalUploadsByUser[userId];
  }
  persistStore(store);
  if (uploads) {
    for (const fileId of Object.keys(uploads)) {
      removePrivateFileFromDisk(userId, uploads[fileId].relPath);
    }
  }
}

function getSafeUserFolder(userId: string): string {
  return userId.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function getPrivateUploadsRoot(userId: string): string {
  return path.join(DATA_DIR, 'uploaded-resumes', getSafeUserFolder(userId));
}

function removePrivateFileFromDisk(userId: string, relPath: string): void {
  try {
    const abs = path.resolve(getPrivateUploadsRoot(userId), relPath);
    const root = path.resolve(getPrivateUploadsRoot(userId));
    if (!abs.startsWith(root + path.sep)) return;
    if (fs.existsSync(abs)) fs.unlinkSync(abs);
  } catch {
    // ignore unlink failure
  }
}

export function savePrivateOriginalResumeFile(
  userId: string,
  params: {
    buffer: Buffer;
    fileName: string;
    fileType: 'pdf' | 'docx' | 'jpg' | 'png';
    mimeType: string;
  }
): OriginalUploadedResumeMeta {
  const store = ensureStoreLoaded();
  const fileId = `orig_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const ext = params.fileType === 'jpg' ? 'jpg' : params.fileType;
  const safeBaseName = path.basename(params.fileName || `resume.${ext}`).replace(/[^a-zA-Z0-9._ -]/g, '_');
  const storedFileName = `${fileId}_${safeBaseName}`;
  const userRoot = getPrivateUploadsRoot(userId);
  if (!fs.existsSync(userRoot)) {
    fs.mkdirSync(userRoot, { recursive: true });
  }

  const targetPath = path.join(userRoot, storedFileName);
  fs.writeFileSync(targetPath, params.buffer);

  const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const meta: OriginalUploadedResumeMeta = {
    fileId,
    fileName: params.fileName || safeBaseName,
    fileType: params.fileType,
    mimeType: params.mimeType,
    byteSize: params.buffer.length,
    sha256,
    uploadedAt: new Date().toISOString(),
  };

  if (!store.originalUploadsByUser) store.originalUploadsByUser = {};
  if (!store.originalUploadsByUser[userId]) store.originalUploadsByUser[userId] = {};
  store.originalUploadsByUser[userId][fileId] = {
    ...meta,
    relPath: storedFileName,
  };
  persistStore(store);

  return meta;
}

export function readPrivateOriginalResumeFile(
  userId: string,
  fileId: string
): { meta: OriginalUploadedResumeMeta; buffer: Buffer } | null {
  const store = ensureStoreLoaded();
  const rec = store.originalUploadsByUser?.[userId]?.[fileId];
  if (!rec) return null;

  const userRoot = path.resolve(getPrivateUploadsRoot(userId));
  const abs = path.resolve(userRoot, rec.relPath);
  if (!abs.startsWith(userRoot + path.sep) || !fs.existsSync(abs)) {
    return null;
  }

  const buffer = fs.readFileSync(abs);
  const { relPath: _rel, ...meta } = rec;
  return { meta, buffer };
}

export function deletePrivateOriginalResumeFile(userId: string, fileId: string): boolean {
  const store = ensureStoreLoaded();
  const rec = store.originalUploadsByUser?.[userId]?.[fileId];
  if (rec) {
    removePrivateFileFromDisk(userId, rec.relPath);
    delete store.originalUploadsByUser![userId][fileId];
  }

  let updatedAny = Boolean(rec);
  const versions = store.resumeVersionsByUser[userId] || [];
  for (let i = 0; i < versions.length; i++) {
    if (versions[i].originalFile?.fileId === fileId) {
      const { originalFile: _removed, ...rest } = versions[i];
      versions[i] = { ...rest, updatedAt: new Date().toISOString() };
      updatedAny = true;
    }
  }
  if (updatedAny) {
    store.resumeVersionsByUser[userId] = versions;
    persistStore(store);
  }
  return updatedAny;
}
