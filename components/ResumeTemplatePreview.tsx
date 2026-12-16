'use client';

import React from 'react';
import { FONT_OPTIONS } from '@/lib/resumeBuilderUtils';
import {
  ResumeBuilderData,
  ResumeBuilderDesign,
  ResumeSectionKey,
} from '@/lib/userToolsStore';

interface ResumeTemplatePreviewProps {
  resume: ResumeBuilderData;
  design: ResumeBuilderDesign;
}

export default function ResumeTemplatePreview({
  resume,
  design,
}: ResumeTemplatePreviewProps) {
  const fontCfg = FONT_OPTIONS.find((f) => f.id === design.fontId) || FONT_OPTIONS[0];
  const accent = design.accentColor || '#4f46e5';
  const hiddenSet = new Set(design.hiddenSections || []);
  const spacingClass =
    design.density === 'compact' || design.templateId === 'compact-impact'
      ? 'space-y-2.5'
      : design.density === 'airy'
      ? 'space-y-6'
      : 'space-y-4';

  const contactItems = [
    resume.email,
    resume.phone,
    resume.location,
    resume.linkedin,
    resume.github,
    resume.website,
  ].filter(Boolean);

  const renderSection = (key: ResumeSectionKey, compact = false) => {
    const headingClass =
      design.templateId === 'editorial-serif'
        ? 'text-xs font-bold uppercase tracking-[0.16em] pb-1 mb-2 border-b-2'
        : design.templateId === 'compact-impact'
        ? 'text-[11px] font-black uppercase tracking-wider pb-0.5 mb-1.5 border-b'
        : 'text-xs font-extrabold uppercase tracking-wider pb-1 mb-2 border-b';

    const bodyTextClass = compact || design.templateId === 'compact-impact'
      ? 'text-[11px] leading-snug text-slate-700'
      : 'text-xs leading-relaxed text-slate-700';

    if (key === 'summary' && resume.summary.trim()) {
      return (
        <section key="summary" className="space-y-1">
          <h3 className={headingClass} style={{ color: accent, borderColor: '#cbd5e1' }}>
            Professional Summary
          </h3>
          <p className={bodyTextClass}>{resume.summary}</p>
        </section>
      );
    }

    if (key === 'skills' && resume.skills.length > 0) {
      return (
        <section key="skills" className="space-y-1.5">
          <h3 className={headingClass} style={{ color: accent, borderColor: '#cbd5e1' }}>
            Technical Skills
          </h3>
          {design.templateId === 'compact-impact' || design.templateId === 'modern-split' ? (
            <div className="flex flex-wrap gap-1">
              {resume.skills.map((skill, idx) => (
                <span
                  key={`${skill}-${idx}`}
                  className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-800 border border-slate-200"
                >
                  {skill}
                </span>
              ))}
            </div>
          ) : (
            <p className={bodyTextClass}>{resume.skills.join('  •  ')}</p>
          )}
        </section>
      );
    }

    if (key === 'experience' && resume.experience.length > 0) {
      return (
        <section key="experience" className="space-y-2.5">
          <h3 className={headingClass} style={{ color: accent, borderColor: '#cbd5e1' }}>
            Work Experience
          </h3>
          <div className="space-y-3">
            {resume.experience.map((exp) => {
              const dateRange = exp.current
                ? `${exp.startDate || 'Start'} – Present`
                : [exp.startDate, exp.endDate].filter(Boolean).join(' – ');
              return (
                <div key={exp.id} className="space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-1">
                    <div className="font-bold text-slate-900 text-xs sm:text-[13px]">
                      {exp.role || 'Role'}
                      {exp.company ? (
                        <span className="font-semibold text-slate-600"> — {exp.company}</span>
                      ) : null}
                    </div>
                    {dateRange && (
                      <span className="text-[11px] font-semibold text-slate-500">{dateRange}</span>
                    )}
                  </div>
                  {exp.location && (
                    <div className="text-[11px] text-slate-500 italic">{exp.location}</div>
                  )}
                  {exp.bullets.filter((b) => b.trim()).length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5">
                      {exp.bullets
                        .filter((b) => b.trim())
                        .map((b, bIdx) => (
                          <li key={bIdx} className={bodyTextClass}>
                            {b}
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      );
    }

    if (key === 'projects' && resume.projects.length > 0) {
      return (
        <section key="projects" className="space-y-2">
          <h3 className={headingClass} style={{ color: accent, borderColor: '#cbd5e1' }}>
            Projects
          </h3>
          <div className="space-y-2">
            {resume.projects.map((proj) => (
              <div key={proj.id} className="space-y-0.5">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <span className="font-bold text-slate-900 text-xs">
                    {proj.name || 'Project'}
                    {proj.techStack ? (
                      <span className="font-medium text-slate-500"> ({proj.techStack})</span>
                    ) : null}
                  </span>
                  {proj.link && (
                    <span className="text-[10px] font-medium text-slate-500 truncate max-w-[180px]">
                      {proj.link}
                    </span>
                  )}
                </div>
                {proj.bullets.filter((b) => b.trim()).length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5">
                    {proj.bullets
                      .filter((b) => b.trim())
                      .map((b, i) => (
                        <li key={i} className={bodyTextClass}>
                          {b}
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </section>
      );
    }

    if (key === 'education' && resume.education.length > 0) {
      return (
        <section key="education" className="space-y-2">
          <h3 className={headingClass} style={{ color: accent, borderColor: '#cbd5e1' }}>
            Education
          </h3>
          <div className="space-y-1.5">
            {resume.education.map((edu) => (
              <div key={edu.id} className="flex flex-wrap items-baseline justify-between gap-1">
                <div className="text-xs text-slate-900">
                  <span className="font-bold">
                    {[edu.degree, edu.field].filter(Boolean).join(' in ') || 'Degree'}
                  </span>
                  {edu.institution ? (
                    <span className="text-slate-600"> — {edu.institution}</span>
                  ) : null}
                  {edu.grade ? (
                    <span className="text-slate-500 text-[11px]"> ({edu.grade})</span>
                  ) : null}
                </div>
                {edu.year && (
                  <span className="text-[11px] font-semibold text-slate-500">{edu.year}</span>
                )}
              </div>
            ))}
          </div>
        </section>
      );
    }

    if (key === 'certifications' && resume.certifications.length > 0) {
      return (
        <section key="certifications" className="space-y-1.5">
          <h3 className={headingClass} style={{ color: accent, borderColor: '#cbd5e1' }}>
            Certifications
          </h3>
          <ul className="list-disc pl-4 space-y-0.5">
            {resume.certifications
              .filter((c) => c.trim())
              .map((cert, i) => (
                <li key={i} className={bodyTextClass}>
                  {cert}
                </li>
              ))}
          </ul>
        </section>
      );
    }

    return null;
  };

  const renderCustomSections = (compact = false) => {
    if (!resume.customSections || resume.customSections.length === 0) return null;
    const headingClass =
      design.templateId === 'editorial-serif'
        ? 'text-xs font-bold uppercase tracking-[0.16em] pb-1 mb-2 border-b-2'
        : design.templateId === 'compact-impact'
        ? 'text-[11px] font-black uppercase tracking-wider pb-0.5 mb-1.5 border-b'
        : 'text-xs font-extrabold uppercase tracking-wider pb-1 mb-2 border-b';
    const bodyTextClass =
      compact || design.templateId === 'compact-impact'
        ? 'text-[11px] leading-snug text-slate-700'
        : 'text-xs leading-relaxed text-slate-700';

    return resume.customSections
      .filter((sec) => sec.items.length > 0)
      .map((sec) => (
        <section key={sec.id} className="space-y-1.5">
          <h3 className={headingClass} style={{ color: accent, borderColor: '#cbd5e1' }}>
            {sec.heading}
          </h3>
          <ul className={`list-disc pl-4 space-y-0.5 ${bodyTextClass}`}>
            {sec.items.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </section>
      ));
  };

  // Modern Split Two-Column Layout
  if (design.templateId === 'modern-split') {
    const sidebarKeys: ResumeSectionKey[] = ['skills', 'education', 'certifications'];
    const mainOrder = design.sectionOrder.filter(
      (k) => !sidebarKeys.includes(k) && !hiddenSet.has(k)
    );
    const sideOrder = design.sectionOrder.filter(
      (k) => sidebarKeys.includes(k) && !hiddenSet.has(k)
    );

    return (
      <div
        id="resume-builder-preview"
        className="bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden text-slate-900 break-words print:border-none print:shadow-none"
        style={{ fontFamily: fontCfg.cssFamily }}
      >
        <div
          className="px-6 py-5 border-b border-slate-200"
          style={{ borderTop: `6px solid ${accent}` }}
        >
          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
            {resume.fullName || 'Your Name'}
          </h2>
          {resume.headline && (
            <p className="text-xs sm:text-sm font-bold mt-0.5" style={{ color: accent }}>
              {resume.headline}
            </p>
          )}
          {contactItems.length > 0 && (
            <p className="text-[11px] text-slate-600 mt-1.5">{contactItems.join('  •  ')}</p>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12">
          <aside className="md:col-span-4 bg-slate-50/90 p-5 border-b md:border-b-0 md:border-r border-slate-200 space-y-4">
            {sideOrder.map((k) => renderSection(k, true))}
          </aside>
          <div className="md:col-span-8 p-5 sm:p-6 space-y-4">
            {mainOrder.map((k) => renderSection(k))}
            {renderCustomSections()}
          </div>
        </div>
      </div>
    );
  }

  // Centered header styles for Classic ATS & Editorial Serif
  const isCentered =
    design.templateId === 'classic-ats' || design.templateId === 'editorial-serif';

  return (
    <div
      id="resume-builder-preview"
      className="bg-white rounded-2xl border border-slate-200 shadow-md p-5 sm:p-8 text-slate-900 break-words space-y-4 print:border-none print:shadow-none"
      style={{
        fontFamily: fontCfg.cssFamily,
        borderTop:
          design.templateId === 'clean-executive' ? `6px solid ${accent}` : undefined,
      }}
    >
      {/* Header */}
      <header
        className={`pb-3.5 border-b-2 ${isCentered ? 'text-center' : 'text-left'}`}
        style={{ borderColor: accent }}
      >
        <h2
          className={`${
            design.templateId === 'editorial-serif'
              ? 'text-2xl tracking-wide font-bold'
              : 'text-xl sm:text-2xl font-black tracking-tight'
          } text-slate-900`}
        >
          {resume.fullName || 'Your Name'}
        </h2>
        {resume.headline && (
          <p className="text-xs sm:text-sm font-bold mt-0.5" style={{ color: accent }}>
            {resume.headline}
          </p>
        )}
        {contactItems.length > 0 && (
          <p className="text-[11px] text-slate-600 mt-1.5">{contactItems.join('  •  ')}</p>
        )}
      </header>

      {/* Sections rendered strictly in user-selected order */}
      <div className={spacingClass}>
        {design.sectionOrder
          .filter((sec) => !hiddenSet.has(sec))
          .map((sec) => renderSection(sec, design.density === 'compact'))}
        {renderCustomSections(design.density === 'compact')}
      </div>
    </div>
  );
}
