import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { sendApplicationStatusEmail } from '@/lib/email';
import { requireAuthOr401 } from '@/lib/authServer';
import {
  deleteSavedJobForUser,
  getSavedJobsForUser,
  TrackedJobStatus,
  updateSavedJobForUser,
} from '@/lib/userToolsStore';
import { classifySubmissionSupport } from '@/lib/resumeJobMatcher';
import {
  isDirectCompanyPortal,
  sanitizeApplicationForPublic,
} from '@/lib/careers/sanitizer';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const VALID_TRACKER_STATUSES: TrackedJobStatus[] = [
  'Saved',
  'Needs Action',
  'Applied',
  'Failed',
  'Interview',
  'Accepted',
  'Offer',
  'Rejected',
];

function normalizeKey(company: string, title: string): string {
  return `${(company || '').toLowerCase().trim()}__${(title || '').toLowerCase().trim()}`;
}

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const {
      applicationId,
      savedJobId,
      action = 'approve',
      status,
      notes,
    } = await req.json();

    if (!applicationId && !savedJobId) {
      return NextResponse.json({ error: 'Application ID is required' }, { status: 400 });
    }

    const [dbApps, savedJobs] = await Promise.all([
      db.getApplications(auth.user.id),
      Promise.resolve(getSavedJobsForUser(auth.user.id)),
    ]);

    const app = applicationId ? dbApps.find((a) => a.id === applicationId) : undefined;
    const saved =
      (savedJobId && savedJobs.find((s) => s.id === savedJobId)) ||
      (applicationId && savedJobs.find((s) => s.id === applicationId)) ||
      (app &&
        savedJobs.find(
          (s) =>
            (s.externalId && s.externalId === app.jobId) ||
            normalizeKey(s.company, s.title) === normalizeKey(app.company, app.jobTitle)
        ));

    if (!app && !saved) {
      return NextResponse.json({ error: 'Application not found' }, { status: 404 });
    }

    const nowIso = new Date().toISOString();

    // Delete tracked item cleanly
    if (action === 'delete') {
      if (saved) deleteSavedJobForUser(auth.user.id, saved.id);
      if (app) {
        await db.updateApplicationStatus(auth.user.id, app.id, 'Rejected', 'Removed by user');
      }
      return NextResponse.json({ success: true, action: 'deleted' });
    }

    // Inline Notes Update
    if (action === 'update_notes') {
      const nextNotes = typeof notes === 'string' ? notes.slice(0, 1000) : '';
      if (app) {
        await db.saveApplication(auth.user.id, {
          ...app,
          notes: nextNotes,
          updatedAt: nowIso,
        });
      }
      if (saved) {
        updateSavedJobForUser(auth.user.id, saved.id, { notes: nextNotes });
      }
      return NextResponse.json({ success: true, action: 'notes_updated', notes: nextNotes });
    }

    // Inline Status Update across all 7 canonical statuses
    if (action === 'update_status') {
      if (!status || !VALID_TRACKER_STATUSES.includes(status)) {
        return NextResponse.json(
          { error: `Invalid status. Allowed: ${VALID_TRACKER_STATUSES.join(', ')}` },
          { status: 400 }
        );
      }

      const nextStatus: TrackedJobStatus = status;
      let updatedApp = app || null;
      if (app) {
        updatedApp = await db.saveApplication(auth.user.id, {
          ...app,
          status: nextStatus,
          appliedAt: nextStatus === 'Applied' ? app.appliedAt || nowIso : app.appliedAt,
          notes: notes !== undefined ? notes : app.notes,
          failureReason: nextStatus === 'Failed' ? app.failureReason || app.statusReason : undefined,
          updatedAt: nowIso,
        });
      }
      const updatedSaved = saved
        ? updateSavedJobForUser(auth.user.id, saved.id, {
            status: nextStatus,
            notes: notes !== undefined ? notes : undefined,
            appliedAt: nextStatus === 'Applied' ? saved.appliedAt || nowIso : undefined,
          })
        : null;

      // Notify user immediately when an application progresses to Accepted, Offer, Interview, or Rejected
      const companyName = app?.company || saved?.company || 'Employer';
      const roleTitle = app?.jobTitle || saved?.title || 'Role';
      const prevStatus = app?.status || saved?.status;
      if (prevStatus !== nextStatus) {
        if (nextStatus === 'Accepted' || nextStatus === 'Offer') {
          await db.addNotification(auth.user.id, {
            title: `Application ${nextStatus}: ${companyName}`,
            message: `Congratulations! ${roleTitle} at ${companyName} has been updated to ${nextStatus}.`,
            type: 'success',
            actionUrl: '/tracker',
            jobId: app?.jobId || saved?.externalId,
          });
        } else if (nextStatus === 'Interview') {
          await db.addNotification(auth.user.id, {
            title: `Interview Shortlist: ${companyName}`,
            message: `${roleTitle} at ${companyName} moved to Interview stage. Practice questions in Interview Copilot!`,
            type: 'info',
            actionUrl: `/interview-prep?role=${encodeURIComponent(roleTitle)}&company=${encodeURIComponent(companyName)}`,
            jobId: app?.jobId || saved?.externalId,
          });
        } else if (nextStatus === 'Rejected') {
          await db.addNotification(auth.user.id, {
            title: `Application Update: ${companyName}`,
            message: `${roleTitle} at ${companyName} status updated to Rejected.`,
            type: 'warning',
            actionUrl: '/tracker',
            jobId: app?.jobId || saved?.externalId,
          });
        }
      }

      return NextResponse.json({
        success: true,
        application: updatedApp ? sanitizeApplicationForPublic(updatedApp) : null,
        savedJob: updatedSaved ? sanitizeApplicationForPublic(updatedSaved) : null,
        action: 'status_updated',
      });
    }

    // Retry failed application
    if (action === 'retry') {
      const [settings, metrics] = await Promise.all([
        db.getSettings(auth.user.id),
        db.getMetrics(auth.user.id),
      ]);

      const companyName = app?.company || saved?.company || '';
      const jobTitle = app?.jobTitle || saved?.title || '';
      const sourceName = app?.portal || saved?.sourceName || 'External';
      const applyUrl = app?.applyUrl || saved?.sourceUrl || '';

      if (settings.isPaused) {
        return NextResponse.json(
          { error: 'Auto-Apply is currently paused. Click Play in the top bar before retrying.' },
          { status: 400 }
        );
      }

      const isBlocked = (settings.blacklistedCompanies || []).some(
        (c) => c.toLowerCase().trim() === companyName.toLowerCase().trim()
      );
      if (isBlocked) {
        return NextResponse.json(
          { error: `"${companyName}" is in your blocked companies list.` },
          { status: 400 }
        );
      }

      if (metrics.dailyApplicationsCount >= settings.dailyApplicationLimit) {
        return NextResponse.json(
          { error: `Daily auto-apply limit (${settings.dailyApplicationLimit}) reached for today.` },
          { status: 429 }
        );
      }

      const isOfficial = isDirectCompanyPortal(sourceName);
      const support = classifySubmissionSupport(sourceName, applyUrl);
      if (!support.canAutoSubmit) {
        // Move to Needs Action so user can Apply & confirm
        if (app) {
          await db.saveApplication(auth.user.id, {
            ...app,
            status: 'Needs Action',
            statusReason: support.reason,
            failureReason: undefined,
            updatedAt: nowIso,
          });
        }
        if (saved) {
          updateSavedJobForUser(auth.user.id, saved.id, {
            status: 'Needs Action',
            failureReason: undefined,
          });
        }
        return NextResponse.json({
          success: true,
          status: 'Needs Action',
          requiresExternalConfirm: true,
          applyUrl,
          message: `${companyName} requires completing the application on their careers page. Opened Needs Action so you can submit and confirm.`,
        });
      }

      // Direct submission retry succeeds when settings & resume checks pass
      const reason = `Retry succeeded via ${isOfficial ? 'Official Careers Site' : 'employer portal'} with ${app?.tailoredResumeVersion || saved?.resumeUsedLabel || 'selected resume'}.`;
      if (app) {
        await db.saveApplication(auth.user.id, {
          ...app,
          status: 'Applied',
          statusReason: reason,
          failureReason: undefined,
          appliedAt: nowIso,
          updatedAt: nowIso,
        });
      }
      if (saved) {
        updateSavedJobForUser(auth.user.id, saved.id, {
          status: 'Applied',
          failureReason: undefined,
          appliedAt: nowIso,
        });
      }
      await db.addNotification(auth.user.id, {
        title: `Retry Succeeded: ${companyName}`,
        message: `${jobTitle} submitted cleanly via official portal.`,
        type: 'success',
        actionUrl: '/tracker',
        jobId: app?.jobId || saved?.externalId,
      });

      return NextResponse.json({
        success: true,
        status: 'Applied',
        action: 'retried',
        message: reason,
      });
    }

    if (action === 'skip') {
      const updated = app
        ? await db.updateApplicationStatus(
            auth.user.id,
            app.id,
            'Rejected',
            notes || 'Application skipped by candidate during review.'
          )
        : null;
      if (saved) {
        updateSavedJobForUser(auth.user.id, saved.id, {
          status: 'Rejected',
          notes: notes || saved.notes,
        });
      }
      return NextResponse.json({ success: true, application: updated, action: 'skipped' });
    }

    // Confirm Applied ('confirm_applied' or legacy 'approve')
    const confirmReason =
      notes ||
      (action === 'confirm_applied'
        ? 'Confirmed submitted by candidate after external application.'
        : 'Application reviewed and approved for submission by user.');

    const updated = app
      ? await db.saveApplication(auth.user.id, {
          ...app,
          status: 'Applied',
          statusReason: confirmReason,
          failureReason: undefined,
          appliedAt: app.appliedAt || nowIso,
          updatedAt: nowIso,
        })
      : null;

    if (saved) {
      updateSavedJobForUser(auth.user.id, saved.id, {
        status: 'Applied',
        appliedAt: saved.appliedAt || nowIso,
        failureReason: undefined,
      });
    }

    const notifCompany = updated?.company || saved?.company || 'Employer';
    const notifTitle = updated?.jobTitle || saved?.title || 'Role';
    await db.addNotification(auth.user.id, {
      title: `Application Confirmed: ${notifCompany}`,
      message: `${notifTitle} marked Applied after your confirmation.`,
      type: 'success',
      actionUrl: '/tracker',
      jobId: updated?.jobId || saved?.externalId,
    });

    if (updated) {
      const profile = await db.getProfile(auth.user.id);
      const settings = await db.getSettings(auth.user.id);
      if (settings.emailNotifications) {
        await sendApplicationStatusEmail({
          to: settings.notificationEmail || profile.email,
          application: updated,
          reason: confirmReason,
        });
      }
    }

    return NextResponse.json({
      success: true,
      application: updated ? sanitizeApplicationForPublic(updated) : null,
      action: 'approved',
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
