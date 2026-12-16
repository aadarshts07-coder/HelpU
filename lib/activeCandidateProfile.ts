import { db } from './db';
import { getResumeVersionsForUser } from './userToolsStore';
import type { UserProfile } from './types';

/**
 * Returns the candidate's effective profile derived from the active Resume Builder
 * version (overlaying existing database profile fields cleanly without deleting any
 * stored database records). Used by resume generation, job search, scoring, and
 * user-approved application workflows instead of the removed Profile Builder page.
 */
export async function getEffectiveCandidateProfile(userId: string): Promise<UserProfile> {
  const baseProfile = await db.getProfile(userId);
  const versions = getResumeVersionsForUser(userId);
  const activeVer = versions[0];

  if (!activeVer || !activeVer.resume) {
    return baseProfile;
  }

  const r = activeVer.resume;
  const targetTitles = Array.from(
    new Set(
      [r.headline?.trim(), activeVer.targetRole?.trim(), ...(baseProfile.targetJobTitles || [])]
        .filter((t): t is string => Boolean(t && t.length > 0))
    )
  );

  const preferredLocations = r.location?.trim()
    ? Array.from(new Set([r.location.trim(), ...(baseProfile.preferredLocations || [])]))
    : baseProfile.preferredLocations;

  const mappedSkills =
    r.skills && r.skills.length > 0
      ? r.skills.map((name, idx) => ({
          id: `rb_sk_${idx}`,
          category: 'Technical' as const,
          name,
          level: 'Advanced' as const,
        }))
      : baseProfile.skills;

  const mappedExperience =
    r.experience && r.experience.length > 0
      ? r.experience.map((e) => ({
          id: e.id,
          company: e.company,
          position: e.role,
          location: e.location,
          startDate: e.startDate,
          endDate: e.endDate,
          current: e.current,
          description: e.bullets.join('\n'),
          highlights: e.bullets,
        }))
      : baseProfile.experience;

  const mappedEducation =
    r.education && r.education.length > 0
      ? r.education.map((ed) => ({
          id: ed.id,
          institution: ed.institution,
          degree: ed.degree,
          fieldOfStudy: ed.field,
          startDate: ed.year,
          endDate: ed.year,
          current: false,
          grade: ed.grade,
        }))
      : baseProfile.education;

  const mappedProjects =
    r.projects && r.projects.length > 0
      ? r.projects.map((p) => ({
          id: p.id,
          title: p.name,
          description: p.bullets.join(' '),
          techStack: p.techStack
            ? p.techStack.split(/[,|]+/).map((s) => s.trim()).filter(Boolean)
            : [],
          liveUrl: p.link,
          bullets: p.bullets,
        }))
      : baseProfile.projects;

  const mappedCertifications =
    r.certifications && r.certifications.length > 0
      ? r.certifications.map((c, idx) => ({
          id: `rb_cert_${idx}`,
          name: c,
          issuer: '',
          issueDate: '',
        }))
      : baseProfile.certifications;

  return {
    ...baseProfile,
    name: r.fullName?.trim() || baseProfile.name,
    email: r.email?.trim() || baseProfile.email,
    phone: r.phone?.trim() || baseProfile.phone,
    location: r.location?.trim() || baseProfile.location,
    linkedInUrl: r.linkedin?.trim() || baseProfile.linkedInUrl,
    githubUrl: r.github?.trim() || baseProfile.githubUrl,
    portfolioUrl: r.website?.trim() || baseProfile.portfolioUrl,
    summary: r.summary?.trim() || baseProfile.summary,
    skills: mappedSkills,
    experience: mappedExperience,
    education: mappedEducation,
    projects: mappedProjects,
    certifications: mappedCertifications,
    targetJobTitles: targetTitles.length > 0 ? targetTitles : ['Software Engineer'],
    preferredLocations: preferredLocations.length > 0 ? preferredLocations : ['Remote'],
    updatedAt: activeVer.updatedAt || baseProfile.updatedAt,
  };
}
