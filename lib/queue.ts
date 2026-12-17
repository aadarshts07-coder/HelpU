import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { JobListing, UserProfile, UserSettings, ApplicationRecord } from './types';
import { executePlaywrightApplication } from '../workers/playwrightRunner';
import { db } from './db';
import { sendApplicationStatusEmail } from './email';
import { getEffectiveCandidateProfile } from './activeCandidateProfile';
import { isDirectCompanyPortal } from './careers/sanitizer';

let applicationQueue: Queue | null = null;
let redisConnection: IORedis | null = null;

function getQueue(): Queue | null {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl || redisUrl.trim() === '') {
    return null;
  }

  if (!applicationQueue) {
    try {
      redisConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
      applicationQueue = new Queue('helpu-applications', { connection: redisConnection });
    } catch (err) {
      console.warn('Redis connection failed, queue will fallback to direct async execution:', err);
      return null;
    }
  }
  return applicationQueue;
}

export interface ApplicationJobData {
  job: JobListing;
  profile: UserProfile;
  settings: UserSettings;
}

/**
 * Triggers an application for a specific job.
 * Enqueues into BullMQ or processes directly with real-time status updates.
 */
export async function queueJobApplication(
  job: JobListing,
  userId: string,
  options?: {
    resumeVersionId?: string;
    resumeVersionLabel?: string;
    resumeUsedType?: 'original' | 'created';
    originalFileId?: string;
    originalFileName?: string;
    allowRetry?: boolean;
  }
): Promise<ApplicationRecord> {
  const profile = await getEffectiveCandidateProfile(userId);
  const settings = await db.getSettings(userId);

  if (settings.isPaused) {
    throw new Error('Auto-Apply is currently paused. Click the Play button in the top bar or resume in Settings.');
  }

  // Prevent duplicates across active or already-applied records
  const existingApps = await db.getApplications(userId);
  const normKey = `${job.company.toLowerCase().trim()}__${job.title.toLowerCase().trim()}`;
  const duplicateApp = existingApps.find(
    (a) =>
      (a.jobId === job.id ||
        `${a.company.toLowerCase().trim()}__${a.jobTitle.toLowerCase().trim()}` === normKey) &&
      (a.status === 'Applied' ||
        a.status === 'Interview' ||
        a.status === 'Offer' ||
        a.status === 'Needs Action' ||
        a.status === 'Needs manual action' ||
        a.status === 'Pending review')
  );
  if (duplicateApp && !options?.allowRetry) {
    throw new Error(`Duplicate prevented: "${job.title}" at ${job.company} is already in your Application Tracker (${duplicateApp.status}).`);
  }

  // Check daily application limit
  const metrics = await db.getMetrics(userId);
  if (metrics.dailyApplicationsCount >= settings.dailyApplicationLimit) {
    throw new Error(`Daily application limit (${settings.dailyApplicationLimit}) reached. Increase limit in Settings to apply for more jobs today.`);
  }

  // Check company blacklist
  const isBlacklisted = settings.blacklistedCompanies.some(c =>
    c.toLowerCase().trim() === job.company.toLowerCase().trim()
  );
  if (isBlacklisted) {
    throw new Error(`Company "${job.company}" is in your blocked companies list.`);
  }

  // Check match score against threshold
  if (job.matchScore < settings.jobMatchThreshold) {
    throw new Error(`Job match score (${job.matchScore}%) is below your minimum threshold (${settings.jobMatchThreshold}%).`);
  }

  // Create initial ApplicationRecord
  const initialRecord: ApplicationRecord = {
    id: `app_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    jobId: job.id,
    jobTitle: job.title,
    company: job.company,
    location: job.location,
    portal: isDirectCompanyPortal(job.portal) ? 'Official Careers Site' : 'Employer Portal',
    applyUrl: job.applyUrl,
    salary: job.salary,
    matchScore: job.matchScore,
    status: 'Needs Action',
    statusReason: 'Queued for review and submission.',
    tailoredResumeId: options?.resumeVersionId,
    tailoredResumeVersion: options?.resumeVersionLabel,
    resumeUsedType: options?.resumeUsedType,
    originalFileId: options?.originalFileId,
    originalFileName: options?.originalFileName,
    screenshots: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await db.saveApplication(userId, initialRecord);

  // Try queueing to BullMQ
  const queue = getQueue();
  if (queue) {
    try {
      await queue.add('submit-application', { job, profile, settings });
      console.log(`[Queue] Added job ${job.id} to BullMQ queue`);
    } catch (err) {
      console.warn('[Queue] Failed to add to BullMQ, executing directly:', err);
      // Fall through to direct execution
      processApplicationDirectly(userId, initialRecord, job, profile, settings);
    }
  } else {
    // Process directly asynchronously without blocking API response
    processApplicationDirectly(userId, initialRecord, job, profile, settings);
  }

  return initialRecord;
}

async function processApplicationDirectly(
  userId: string,
  record: ApplicationRecord,
  job: JobListing,
  profile: UserProfile,
  settings: UserSettings
) {
  try {
    const result = await executePlaywrightApplication(job, profile, settings);

    const updated = await db.saveApplication(userId, {
      ...record,
      status: result.status,
      statusReason: result.statusReason,
      failureReason: result.status === 'Failed' ? result.statusReason : undefined,
      screenshots: result.screenshots,
      requiresAttentionReason: result.requiresAttentionReason,
      questionsAnswered: result.questionsAnswered,
      appliedAt: result.status === 'Applied' ? new Date().toISOString() : undefined,
      updatedAt: new Date().toISOString(),
    });

    // In-app notification
    let notifType: 'success' | 'warning' | 'error' | 'info' = 'info';
    if (result.status === 'Applied') notifType = 'success';
    if (result.status === 'Needs Action' || result.status === 'Needs manual action') notifType = 'warning';
    if (result.status === 'Failed') notifType = 'error';

    await db.addNotification(userId, {
      title: `Application ${result.status}: ${job.company}`,
      message: `${job.title} at ${job.company} — ${result.statusReason}`,
      type: notifType,
      actionUrl: '/tracker',
      jobId: job.id,
    });

    // Email notification if enabled
    if (settings.emailNotifications) {
      await sendApplicationStatusEmail({
        to: settings.notificationEmail || profile.email,
        application: updated,
        reason: result.statusReason,
      });
    }
  } catch (err: any) {
    console.error('Direct application execution error:', err);
    await db.updateApplicationStatus(userId, record.id, 'Failed', err.message || 'Worker processing error');
  }
}
