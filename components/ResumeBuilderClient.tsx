'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  FileText,
  Sparkles,
  Download,
  Printer,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Save,
  Copy,
  Check,
  Target,
  Palette,
  Type,
  Layers,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Lightbulb,
  X,
  Upload,
  Briefcase,
} from 'lucide-react';
import ResumeTemplatePreview from './ResumeTemplatePreview';
import ResumeImportModal from './ResumeImportModal';
import {
  COLOR_PRESETS,
  DEFAULT_DESIGN,
  EXTERNAL_RESUME_TOOLS,
  FONT_OPTIONS,
  SECTION_LABELS,
  SUGGESTED_BULLETS,
  SUGGESTED_SUMMARIES,
  TEMPLATE_OPTIONS,
  analyzeResumeAgainstJob,
  computeCompletenessScore,
  enhanceBulletPoint,
  exportResumeToPdf,
  rewriteSummaryWithTone,
} from '@/lib/resumeBuilderUtils';
import {
  CoverLetterDraft,
  OriginalUploadedResumeMeta,
  ResumeBuilderData,
  ResumeBuilderDesign,
  ResumeBuilderVersionRecord,
  ResumeSectionKey,
} from '@/lib/userToolsStore';

const LOCAL_DRAFT_KEY = 'helpu_resume_builder_draft_v1';

const EMPTY_RESUME: ResumeBuilderData = {
  fullName: 'Alex Morgan',
  headline: 'Full Stack Software Engineer',
  email: 'alex.morgan@example.com',
  phone: '+1 (555) 234-5678',
  location: 'Remote / Austin, TX',
  linkedin: 'linkedin.com/in/alexmorgan',
  github: 'github.com/alexmorgan',
  website: '',
  summary:
    'Full Stack Software Engineer with 4+ years building scalable TypeScript, React, Next.js, and Node.js applications. Focused on reliability, accessible mobile UX, and measurable performance improvements.',
  skills: ['TypeScript', 'React', 'Next.js', 'Node.js', 'PostgreSQL', 'Tailwind CSS', 'Docker'],
  experience: [
    {
      id: 'exp_init_1',
      company: 'TechFlow Solutions',
      role: 'Senior Full Stack Engineer',
      location: 'Remote',
      startDate: '2022-03',
      endDate: '',
      current: true,
      bullets: [
        'Architected Next.js and Node.js modules serving 120K+ monthly users while cutting p95 latency by 42%.',
        'Built automated CI/CD checks and Playwright suites, reducing production regressions by 35%.',
      ],
    },
  ],
  education: [
    {
      id: 'edu_init_1',
      institution: 'State University',
      degree: 'B.S.',
      field: 'Computer Science',
      year: '2021',
      grade: '3.8 GPA',
    },
  ],
  projects: [
    {
      id: 'proj_init_1',
      name: 'CloudMetrics Dashboard',
      techStack: 'Next.js, TypeScript, PostgreSQL',
      link: '',
      bullets: ['Real-time service latency monitor with configurable alert webhooks.'],
    },
  ],
  certifications: ['AWS Certified Developer - Associate'],
};

const BUILDER_STEPS = [
  '1. Contact',
  '2. Summary',
  '3. Experience',
  '4. Education',
  '5. Skills & Projects',
  '6. Design, Match & Letter',
];

export default function ResumeBuilderClient() {
  const router = useRouter();
  const [stepIndex, setStepIndex] = useState(0);
  const [mobileView, setMobileView] = useState<'editor' | 'preview'>('editor');

  const [versionId, setVersionId] = useState<string>('rbv_default');
  const [versionLabel, setVersionLabel] = useState<string>('Master Resume');
  const [resume, setResume] = useState<ResumeBuilderData>(EMPTY_RESUME);
  const [design, setDesign] = useState<ResumeBuilderDesign>(DEFAULT_DESIGN);
  const [coverLetter, setCoverLetter] = useState<CoverLetterDraft>({
    recipientName: 'Hiring Manager',
    companyName: '',
    targetRole: 'Full Stack Software Engineer',
    body: '',
  });
  const [targetJobDescription, setTargetJobDescription] = useState('');

  const [savedVersions, setSavedVersions] = useState<ResumeBuilderVersionRecord[]>([]);
  const [savingVersion, setSavingVersion] = useState(false);
  const [exportingDocx, setExportingDocx] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState<string>('Autosave ready');
  const [newSkill, setNewSkill] = useState('');
  const [newCert, setNewCert] = useState('');
  const [copiedLetter, setCopiedLetter] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [openingJobs, setOpeningJobs] = useState(false);

  const [originalFile, setOriginalFile] = useState<OriginalUploadedResumeMeta | undefined>(undefined);
  const [previewTab, setPreviewTab] = useState<'original' | 'edited'>('edited');
  const [docxPreviewHtml, setDocxPreviewHtml] = useState<string>('');
  const [docxPreviewLoading, setDocxPreviewLoading] = useState<boolean>(false);
  const [deletingOriginal, setDeletingOriginal] = useState<boolean>(false);

  useEffect(() => {
    if (!originalFile || originalFile.fileType !== 'docx') {
      setDocxPreviewHtml('');
      return;
    }
    let active = true;
    setDocxPreviewLoading(true);
    fetch(`/api/resume-builder/original/${encodeURIComponent(originalFile.fileId)}?preview=docx`, {
      cache: 'no-store',
    })
      .then((r) => r.json())
      .then((d) => {
        if (active && d?.html) setDocxPreviewHtml(d.html);
      })
      .catch(() => { })
      .finally(() => {
        if (active) setDocxPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [originalFile?.fileId, originalFile?.fileType]);

  const notify = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  // Load saved versions + fallback prefill from user profile on initial mount
  const loadInitialData = useCallback(async () => {
    try {
      const [verRes, profRes] = await Promise.all([
        fetch('/api/resume-builder/versions', { cache: 'no-store' }),
        fetch('/api/profile', { cache: 'no-store' }),
      ]);

      if (verRes.ok) {
        const verData = await verRes.json();
        const list: ResumeBuilderVersionRecord[] = verData.versions || [];
        setSavedVersions(list);
        if (list.length > 0) {
          const latest = list[0];
          setVersionId(latest.id);
          setVersionLabel(latest.label);
          setResume(latest.resume);
          setDesign(latest.design);
          setCoverLetter(latest.coverLetter);
          setTargetJobDescription(latest.targetJobDescription || '');
          setOriginalFile(latest.originalFile);
          setPreviewTab(latest.originalFile ? 'original' : 'edited');
          return;
        }
      }

      // Check local draft before falling back to profile
      if (typeof window !== 'undefined') {
        const localRaw = localStorage.getItem(LOCAL_DRAFT_KEY);
        if (localRaw) {
          const parsed = JSON.parse(localRaw);
          if (parsed?.resume) {
            setResume(parsed.resume);
            if (parsed.design) setDesign(parsed.design);
            if (parsed.coverLetter) setCoverLetter(parsed.coverLetter);
            if (parsed.targetJobDescription) setTargetJobDescription(parsed.targetJobDescription);
            return;
          }
        }
      }

      if (profRes.ok) {
        const profData = await profRes.json();
        const p = profData.profile;
        if (p) {
          setResume({
            fullName: p.name || EMPTY_RESUME.fullName,
            headline: p.targetJobTitles?.[0] || EMPTY_RESUME.headline,
            email: p.email || '',
            phone: p.phone || '',
            location: p.location || '',
            linkedin: p.linkedInUrl || '',
            github: p.githubUrl || '',
            website: p.portfolioUrl || '',
            summary: p.summary || EMPTY_RESUME.summary,
            skills: Array.isArray(p.skills)
              ? p.skills.map((s: any) => (typeof s === 'string' ? s : s.name)).filter(Boolean)
              : EMPTY_RESUME.skills,
            experience:
              Array.isArray(p.experience) && p.experience.length > 0
                ? p.experience.map((e: any, idx: number) => ({
                  id: e.id || `exp_${idx}`,
                  company: e.company || '',
                  role: e.position || '',
                  location: e.location || '',
                  startDate: e.startDate || '',
                  endDate: e.endDate || '',
                  current: Boolean(e.current),
                  bullets: Array.isArray(e.highlights) ? e.highlights : [],
                }))
                : EMPTY_RESUME.experience,
            education:
              Array.isArray(p.education) && p.education.length > 0
                ? p.education.map((ed: any, idx: number) => ({
                  id: ed.id || `edu_${idx}`,
                  institution: ed.institution || '',
                  degree: ed.degree || '',
                  field: ed.fieldOfStudy || '',
                  year: ed.endDate || ed.startDate || '',
                  grade: ed.grade || '',
                }))
                : EMPTY_RESUME.education,
            projects:
              Array.isArray(p.projects) && p.projects.length > 0
                ? p.projects.map((pr: any, idx: number) => ({
                  id: pr.id || `proj_${idx}`,
                  name: pr.name || '',
                  techStack: Array.isArray(pr.technologies)
                    ? pr.technologies.join(', ')
                    : pr.technologies || '',
                  link: pr.link || '',
                  bullets: pr.description ? [pr.description] : [],
                }))
                : EMPTY_RESUME.projects,
            certifications: Array.isArray(p.certifications)
              ? p.certifications.map((c: any) => (typeof c === 'string' ? c : c.name)).filter(Boolean)
              : EMPTY_RESUME.certifications,
          });
        }
      }
    } catch {
      // keep default template data
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  // Debounced autosave to localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(
          LOCAL_DRAFT_KEY,
          JSON.stringify({ resume, design, coverLetter, targetJobDescription })
        );
        setAutosaveStatus(`Autosaved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
      } catch {
        // storage quota
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [resume, design, coverLetter, targetJobDescription]);

  const matchAnalysis = useMemo(
    () => analyzeResumeAgainstJob(resume, targetJobDescription),
    [resume, targetJobDescription]
  );

  const completeness = useMemo(() => computeCompletenessScore(resume), [resume]);

  const handleSaveVersion = async (asNewCopy = false) => {
    setSavingVersion(true);
    try {
      const targetId = asNewCopy ? `rbv_${Date.now()}` : versionId;
      const targetLabel = asNewCopy ? `${versionLabel} (Copy)` : versionLabel;

      const res = await fetch('/api/resume-builder/versions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: targetId,
          label: targetLabel.trim() || 'Untitled Resume',
          targetRole: resume.headline || 'Software Engineer',
          resume,
          design,
          coverLetter,
          targetJobDescription,
          originalFile,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save version');

      const savedVer: ResumeBuilderVersionRecord = data.version;
      setVersionId(savedVer.id);
      setVersionLabel(savedVer.label);
      setOriginalFile(savedVer.originalFile);
      setSavedVersions((prev) => [
        savedVer,
        ...prev.filter((v) => v.id !== savedVer.id),
      ]);
      notify('success', `Saved version "${savedVer.label}".`);
    } catch (err: any) {
      notify('error', err.message || 'Failed to save resume version');
    } finally {
      setSavingVersion(false);
    }
  };

  const handleConfirmImportedVersion = async (
    importedResume: ResumeBuilderData,
    suggestedVersionLabel: string,
    importedOriginalFile?: OriginalUploadedResumeMeta
  ) => {
    const newId = `rbv_${Date.now()}`;
    const cleanLabel = suggestedVersionLabel.trim() || `Imported Resume (${new Date().toLocaleDateString()})`;
    const freshCoverLetter: CoverLetterDraft = {
      recipientName: 'Hiring Manager',
      companyName: '',
      targetRole: importedResume.headline || '',
      body: '',
    };
    const res = await fetch('/api/resume-builder/versions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: newId,
        label: cleanLabel,
        targetRole: importedResume.headline || importedResume.fullName || 'Uploaded Resume',
        resume: importedResume,
        design,
        coverLetter: freshCoverLetter,
        targetJobDescription: '',
        originalFile: importedOriginalFile,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not create new resume version');

    const savedVer: ResumeBuilderVersionRecord = data.version;
    const linkedOriginal = savedVer.originalFile || importedOriginalFile;
    setSavedVersions((prev) => [savedVer, ...prev]);
    setVersionId(savedVer.id);
    setVersionLabel(savedVer.label);
    setResume(savedVer.resume);
    setCoverLetter(freshCoverLetter);
    setTargetJobDescription('');
    setOriginalFile(linkedOriginal);
    setPreviewTab(linkedOriginal ? 'original' : 'edited');
    setStepIndex(0);
    setMobileView('preview');
    setShowImportModal(false);
    notify('success', `Created new version "${savedVer.label}" with your untouched original file preserved.`);
  };

  const handleSelectVersion = (ver: ResumeBuilderVersionRecord) => {
    setVersionId(ver.id);
    setVersionLabel(ver.label);
    setResume(ver.resume);
    setDesign(ver.design);
    setCoverLetter(ver.coverLetter);
    setTargetJobDescription(ver.targetJobDescription || '');
    setOriginalFile(ver.originalFile);
    setPreviewTab(ver.originalFile ? 'original' : 'edited');
    fetch('/api/resume-builder/versions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: ver.id }),
    }).catch(() => { });
    notify('success', `Loaded "${ver.label}".`);
  };

  const handleDeleteOriginalFile = async () => {
    if (!originalFile) return;
    setDeletingOriginal(true);
    try {
      const res = await fetch(
        `/api/resume-builder/original/${encodeURIComponent(originalFile.fileId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Could not delete original file.');
      }
      const deletedId = originalFile.fileId;
      setOriginalFile(undefined);
      setPreviewTab('edited');
      setDocxPreviewHtml('');
      setSavedVersions((prev) =>
        prev.map((v) =>
          v.originalFile?.fileId === deletedId ? { ...v, originalFile: undefined } : v
        )
      );
      notify('success', 'Original uploaded file permanently deleted.');
    } catch (err: any) {
      notify('error', err?.message || 'Failed to delete original file');
    } finally {
      setDeletingOriginal(false);
    }
  };

  const handleDeleteVersion = async (id: string) => {
    try {
      const res = await fetch(`/api/resume-builder/versions?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setSavedVersions((prev) => prev.filter((v) => v.id !== id));
        notify('success', 'Version deleted.');
      }
    } catch {
      notify('error', 'Failed to delete version');
    }
  };

  const handleDeleteAllBuilderData = async () => {
    if (!window.confirm('Permanently delete all your Resume Builder versions, drafts, and cover letters?')) {
      return;
    }
    try {
      await fetch('/api/resume-builder/versions?all=true', { method: 'DELETE' });
      if (typeof window !== 'undefined') localStorage.removeItem(LOCAL_DRAFT_KEY);
      setSavedVersions([]);
      setResume(EMPTY_RESUME);
      setDesign(DEFAULT_DESIGN);
      setCoverLetter({
        recipientName: 'Hiring Manager',
        companyName: '',
        targetRole: '',
        body: '',
      });
      setTargetJobDescription('');
      notify('success', 'All Resume Builder data deleted.');
    } catch {
      notify('error', 'Could not delete resume data');
    }
  };

  const handleDownloadDocx = async () => {
    setExportingDocx(true);
    try {
      const res = await fetch('/api/resume-builder/export-docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resume, design }),
      });
      if (!res.ok) throw new Error('DOCX export failed');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(resume.fullName || 'Resume').replace(/[^a-z0-9]+/gi, '_')}_Resume.docx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (err: any) {
      notify('error', err.message || 'DOCX download failed');
    } finally {
      setExportingDocx(false);
    }
  };

  const moveSectionOrder = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= design.sectionOrder.length) return;
    const nextOrder = [...design.sectionOrder];
    [nextOrder[index], nextOrder[target]] = [nextOrder[target], nextOrder[index]];
    setDesign({ ...design, sectionOrder: nextOrder });
  };

  const generateCoverLetterDraft = () => {
    const company = coverLetter.companyName.trim() || 'your team';
    const role = coverLetter.targetRole.trim() || resume.headline || 'the open role';
    const recipient = coverLetter.recipientName.trim() || 'Hiring Manager';
    const matched = matchAnalysis.matchingKeywords.slice(0, 5);
    const highlights = resume.experience[0]?.bullets?.[0] || resume.summary;

    const draft = `Dear ${recipient},

I am excited to apply for the ${role} position at ${company}. With background as a ${resume.headline || 'software engineer'} specializing in ${matched.length > 0 ? matched.join(', ') : resume.skills.slice(0, 5).join(', ')
      }, I bring hands-on experience shipping reliable, high-impact products.

In my recent role at ${resume.experience[0]?.company || 'my organization'}, I ${highlights ? highlights.replace(/^[A-Z]/, (c) => c.toLowerCase()) : 'delivered scalable applications across the full stack.'
      } I am especially drawn to ${company} for the opportunity to contribute directly to engineering execution and customer impact.

Thank you for your time and consideration. I welcome the chance to discuss how my skills align with your team's goals.

Sincerely,
${resume.fullName}
${[resume.email, resume.phone].filter(Boolean).join(' • ')}`;

    setCoverLetter({ ...coverLetter, body: draft });
    notify('success', 'Generated tailored cover letter draft.');
  };

  return (
    <div className="space-y-6">
      {/* Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-4 right-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 lg:left-auto lg:translate-x-0 lg:bottom-6 lg:right-6 z-50 flex items-center justify-between gap-2.5 px-4 py-3 rounded-2xl shadow-xl text-xs font-bold border ${toast.type === 'success'
            ? 'bg-emerald-600 text-white border-emerald-500'
            : 'bg-rose-600 text-white border-rose-500'
            }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg hover:bg-white/15"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header & Primary Export Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200 print:hidden">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
              <FileText className="w-6 h-6 text-indigo-600 shrink-0" />
              <span>Resume Builder</span>
            </h1>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              {autosaveStatus}
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-1 max-w-3xl">
            Step-by-step ATS resume builder with 5 original templates, keyword match scoring, cover letter builder, and PDF/DOCX downloads.
          </p>
        </div>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={savingVersion}
            onClick={() => handleSaveVersion(false)}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs touch-manipulation"
          >
            <Save className="w-4 h-4 text-indigo-600" />
            <span>{savingVersion ? 'Saving...' : 'Save Version'}</span>
          </button>

          {originalFile && (
            <a
              href={`/api/resume-builder/original/${encodeURIComponent(originalFile.fileId)}?download=1`}
              download={originalFile.fileName}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs touch-manipulation"
            >
              <Download className="w-4 h-4" />
              <span>Download Original</span>
            </a>
          )}

          <button
            type="button"
            onClick={() => exportResumeToPdf(resume, design)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm touch-manipulation"
          >
            <Download className="w-4 h-4" />
            <span>Download PDF</span>
          </button>

          <button
            type="button"
            disabled={exportingDocx}
            onClick={handleDownloadDocx}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm touch-manipulation"
          >
            <Download className="w-4 h-4" />
            <span>{exportingDocx ? 'Exporting...' : 'Download DOCX'}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 touch-manipulation"
          >
            <Printer className="w-4 h-4" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Saved Versions Bar & Completeness Meter */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3 print:hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <label htmlFor="rb-version-name" className="text-xs font-bold text-slate-700 shrink-0">
              Active Version Name:
            </label>
            <input
              id="rb-version-name"
              type="text"
              value={versionLabel}
              onChange={(e) => setVersionLabel(e.target.value)}
              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 text-base sm:text-xs font-semibold outline-none w-full sm:w-52"
            />
            <button
              type="button"
              onClick={() => handleSaveVersion(true)}
              className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold touch-manipulation"
            >
              + Save as New Version
            </button>
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl border border-violet-300 bg-violet-50 hover:bg-violet-100 text-violet-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 touch-manipulation"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Existing Resume</span>
            </button>
            <button
              type="button"
              disabled={openingJobs}
              onClick={async () => {
                setOpeningJobs(true);
                let targetId = versionId;
                try {
                  const res = await fetch('/api/resume-builder/versions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      id: versionId,
                      label: versionLabel.trim() || 'Untitled Resume',
                      targetRole: resume.headline || 'Software Engineer',
                      resume,
                      design,
                      coverLetter,
                      targetJobDescription,
                      originalFile,
                    }),
                  });
                  const d = await res.json().catch(() => ({}));
                  if (res.ok && d?.version?.id) {
                    targetId = d.version.id;
                  }
                } catch {
                  // Navigate even if draft sync fails
                } finally {
                  setOpeningJobs(false);
                }
                const q = new URLSearchParams({ resumeId: targetId });
                if (previewTab === 'original' && originalFile) {
                  q.set('useOriginal', '1');
                }
                router.push(`/jobs?${q.toString()}`);
              }}
              className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl border border-indigo-300 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-60 touch-manipulation"
            >
              <Briefcase className="w-3.5 h-3.5" />
              <span>{openingJobs ? 'Opening Jobs…' : 'Find Matching Jobs'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setVersionId(`rbv_${Date.now()}`);
                setVersionLabel(`${resume.headline || 'Target Role'} Tailor`);
                setStepIndex(5);
                notify('success', 'Created tailored draft — paste a job description below to score & customize.');
              }}
              className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold touch-manipulation"
            >
              Tailor for a Job →
            </button>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="text-xs font-bold text-slate-700">
              Resume Strength: <span className="text-indigo-600">{completeness.percent}%</span>
            </span>
            <div className="w-28 h-2 rounded-full bg-slate-100 overflow-hidden border border-slate-200">
              <div
                className="h-full bg-indigo-600 transition-all"
                style={{ width: `${completeness.percent}%` }}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {savedVersions.map((ver) => (
            <div
              key={ver.id}
              className={`inline-flex items-center rounded-xl border text-xs font-bold overflow-hidden ${ver.id === versionId
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
            >
              <button
                type="button"
                onClick={() => handleSelectVersion(ver)}
                className="px-3 py-1.5 min-h-[36px] hover:opacity-90"
              >
                {ver.label}
              </button>
              <button
                type="button"
                onClick={() => handleDeleteVersion(ver.id)}
                aria-label={`Delete ${ver.label}`}
                className="px-2 py-1.5 min-h-[36px] border-l border-black/10 hover:bg-rose-500 hover:text-white transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Mobile View Switcher (Editor vs Live Preview) */}
      <div className="lg:hidden grid grid-cols-1 min-[340px]:grid-cols-2 p-1 bg-slate-100 rounded-xl border border-slate-200 print:hidden">
        <button
          type="button"
          onClick={() => setMobileView('editor')}
          className={`min-h-[44px] rounded-lg text-xs font-bold transition-all ${mobileView === 'editor' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600'
            }`}
        >
          Step-by-Step Form
        </button>
        <button
          type="button"
          onClick={() => setMobileView('preview')}
          className={`min-h-[44px] rounded-lg text-xs font-bold transition-all ${mobileView === 'preview' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600'
            }`}
        >
          Live Resume Preview
        </button>
      </div>

      {/* Main Split Builder */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT: Step-by-step Editor */}
        <div
          className={`${mobileView === 'editor' ? 'block' : 'hidden'
            } lg:block lg:col-span-6 space-y-5 print:hidden`}
        >
          {/* Step Tabs */}
          <div className="bg-white rounded-2xl border border-slate-200 p-2 flex flex-wrap gap-1.5 shadow-xs">
            {BUILDER_STEPS.map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => setStepIndex(idx)}
                className={`min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all touch-manipulation ${stepIndex === idx
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
            {/* STEP 0: Contact */}
            {stepIndex === 0 && (
              <div className="space-y-3.5">
                <h2 className="text-base font-bold text-slate-900">Contact &amp; Headline</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
                    <input
                      type="text"
                      value={resume.fullName}
                      onChange={(e) => setResume({ ...resume, fullName: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Target Headline</label>
                    <input
                      type="text"
                      value={resume.headline}
                      onChange={(e) => setResume({ ...resume, headline: e.target.value })}
                      placeholder="e.g. Senior Full Stack Engineer"
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Email</label>
                    <input
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      value={resume.email}
                      onChange={(e) => setResume({ ...resume, email: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Phone</label>
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={resume.phone}
                      onChange={(e) => setResume({ ...resume, phone: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Location</label>
                    <input
                      type="text"
                      value={resume.location}
                      onChange={(e) => setResume({ ...resume, location: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">LinkedIn URL</label>
                    <input
                      type="url"
                      inputMode="url"
                      value={resume.linkedin || ''}
                      onChange={(e) => setResume({ ...resume, linkedin: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">GitHub URL</label>
                    <input
                      type="url"
                      inputMode="url"
                      value={resume.github || ''}
                      onChange={(e) => setResume({ ...resume, github: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Portfolio / Website</label>
                    <input
                      type="url"
                      inputMode="url"
                      value={resume.website || ''}
                      onChange={(e) => setResume({ ...resume, website: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* STEP 1: Summary + Tone Switcher + Suggestions */}
            {stepIndex === 1 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900">Professional Summary</h2>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'technical', label: 'Technical Tone' },
                        { id: 'executive', label: 'Executive Tone' },
                        { id: 'leadership', label: 'Leadership Tone' },
                        { id: 'early-career', label: 'Early Career' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setResume({ ...resume, summary: rewriteSummaryWithTone(resume, t.id) });
                          notify('success', `Applied ${t.label} summary.`);
                        }}
                        className="min-h-[36px] px-2.5 py-1 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold touch-manipulation"
                      >
                        ✨ {t.label}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={5}
                  value={resume.summary}
                  onChange={(e) => setResume({ ...resume, summary: e.target.value })}
                  placeholder="Write a concise 2–4 line summary highlighting your core stack and measurable impact..."
                  className="w-full p-3 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500 leading-relaxed"
                />

                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Lightbulb className="w-4 h-4 text-amber-500" />
                    Suggested Summaries (click to insert)
                  </span>
                  <div className="space-y-2">
                    {SUGGESTED_SUMMARIES.map((s) => (
                      <button
                        key={s.category}
                        type="button"
                        onClick={() => setResume({ ...resume, summary: s.text })}
                        className="w-full text-left p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-indigo-50/60 hover:border-indigo-200 transition-all space-y-1"
                      >
                        <span className="text-xs font-bold text-indigo-700 block">{s.category}</span>
                        <span className="text-xs text-slate-600 block leading-relaxed">{s.text}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2: Experience + Suggested Bullet Points */}
            {stepIndex === 2 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">Work Experience</h2>
                  <button
                    type="button"
                    onClick={() =>
                      setResume({
                        ...resume,
                        experience: [
                          ...resume.experience,
                          {
                            id: `exp_${Date.now()}`,
                            company: '',
                            role: '',
                            location: '',
                            startDate: '',
                            endDate: '',
                            current: false,
                            bullets: [''],
                          },
                        ],
                      })
                    }
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Role</span>
                  </button>
                </div>

                <div className="space-y-4">
                  {resume.experience.map((exp, eIdx) => (
                    <div
                      key={exp.id}
                      className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-700">Role #{eIdx + 1}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setResume({
                              ...resume,
                              experience: resume.experience.filter((item) => item.id !== exp.id),
                            })
                          }
                          className="min-h-[36px] px-2.5 text-xs font-bold text-rose-600 hover:bg-rose-50 rounded-lg inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          value={exp.role}
                          onChange={(e) => {
                            const updated = [...resume.experience];
                            updated[eIdx] = { ...exp, role: e.target.value };
                            setResume({ ...resume, experience: updated });
                          }}
                          placeholder="Job Title"
                          className="min-h-[42px] px-3 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200 bg-white outline-none focus:border-indigo-500"
                        />
                        <input
                          type="text"
                          value={exp.company}
                          onChange={(e) => {
                            const updated = [...resume.experience];
                            updated[eIdx] = { ...exp, company: e.target.value };
                            setResume({ ...resume, experience: updated });
                          }}
                          placeholder="Company"
                          className="min-h-[42px] px-3 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200 bg-white outline-none focus:border-indigo-500"
                        />
                        <input
                          type="text"
                          value={exp.startDate}
                          onChange={(e) => {
                            const updated = [...resume.experience];
                            updated[eIdx] = { ...exp, startDate: e.target.value };
                            setResume({ ...resume, experience: updated });
                          }}
                          placeholder="Start (e.g. 2022-03)"
                          className="min-h-[42px] px-3 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200 bg-white outline-none focus:border-indigo-500"
                        />
                        <input
                          type="text"
                          value={exp.current ? 'Present' : exp.endDate}
                          disabled={exp.current}
                          onChange={(e) => {
                            const updated = [...resume.experience];
                            updated[eIdx] = { ...exp, endDate: e.target.value };
                            setResume({ ...resume, experience: updated });
                          }}
                          placeholder="End (e.g. 2024-08)"
                          className="min-h-[42px] px-3 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200 bg-white outline-none focus:border-indigo-500 disabled:opacity-60"
                        />
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={exp.current}
                          onChange={(e) => {
                            const updated = [...resume.experience];
                            updated[eIdx] = { ...exp, current: e.target.checked };
                            setResume({ ...resume, experience: updated });
                          }}
                        />
                        <span>Currently working here</span>
                      </label>

                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="block text-[11px] font-bold text-slate-600 uppercase">
                            Impact Bullet Points (one per line)
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const updatedBullets = exp.bullets.map((b) =>
                                b.trim() ? enhanceBulletPoint(b).improved : b
                              );
                              const updated = [...resume.experience];
                              updated[eIdx] = { ...exp, bullets: updatedBullets };
                              setResume({ ...resume, experience: updated });
                              notify('success', 'Strengthened action verbs & added metric prompts where missing.');
                            }}
                            className="min-h-[32px] px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>Enhance Bullet Impact</span>
                          </button>
                        </div>
                        <textarea
                          rows={4}
                          value={exp.bullets.join('\n')}
                          onChange={(e) => {
                            const updated = [...resume.experience];
                            updated[eIdx] = { ...exp, bullets: e.target.value.split('\n') };
                            setResume({ ...resume, experience: updated });
                          }}
                          className="w-full p-3 text-base sm:text-xs rounded-xl border border-slate-200 bg-white outline-none focus:border-indigo-500 leading-relaxed"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {/* Suggested Bullets Bank */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-indigo-600" />
                    Suggested Action Bullet Points (adds to Role #1)
                  </span>
                  <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                    {SUGGESTED_BULLETS.map((grp) => (
                      <div key={grp.category} className="space-y-1">
                        <span className="text-[11px] font-bold text-slate-500 uppercase">
                          {grp.category}
                        </span>
                        {grp.bullets.map((b, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              if (resume.experience.length === 0) return;
                              const updated = [...resume.experience];
                              updated[0] = {
                                ...updated[0],
                                bullets: [...updated[0].bullets.filter(Boolean), b],
                              };
                              setResume({ ...resume, experience: updated });
                              notify('success', 'Bullet added to top experience role.');
                            }}
                            className="w-full text-left p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-indigo-50/70 hover:border-indigo-200 text-xs text-slate-700 transition-colors"
                          >
                            + {b}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 3: Education & Certifications */}
            {stepIndex === 3 && (
              <div className="space-y-5">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-slate-900">Education</h2>
                    <button
                      type="button"
                      onClick={() =>
                        setResume({
                          ...resume,
                          education: [
                            ...resume.education,
                            {
                              id: `edu_${Date.now()}`,
                              institution: '',
                              degree: '',
                              field: '',
                              year: '',
                              grade: '',
                            },
                          ],
                        })
                      }
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Education</span>
                    </button>
                  </div>

                  {resume.education.map((edu, idx) => (
                    <div
                      key={edu.id}
                      className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          value={edu.institution}
                          onChange={(e) => {
                            const updated = [...resume.education];
                            updated[idx] = { ...edu, institution: e.target.value };
                            setResume({ ...resume, education: updated });
                          }}
                          placeholder="University / School"
                          className="min-h-[42px] px-3 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200 bg-white"
                        />
                        <input
                          type="text"
                          value={edu.degree}
                          onChange={(e) => {
                            const updated = [...resume.education];
                            updated[idx] = { ...edu, degree: e.target.value };
                            setResume({ ...resume, education: updated });
                          }}
                          placeholder="Degree (e.g. B.S.)"
                          className="min-h-[42px] px-3 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200 bg-white"
                        />
                        <input
                          type="text"
                          value={edu.field}
                          onChange={(e) => {
                            const updated = [...resume.education];
                            updated[idx] = { ...edu, field: e.target.value };
                            setResume({ ...resume, education: updated });
                          }}
                          placeholder="Field of Study"
                          className="min-h-[42px] px-3 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200 bg-white"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          value={edu.year}
                          onChange={(e) => {
                            const updated = [...resume.education];
                            updated[idx] = { ...edu, year: e.target.value };
                            setResume({ ...resume, education: updated });
                          }}
                          placeholder="Graduation Year"
                          className="min-h-[42px] px-3 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200 bg-white"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setResume({
                            ...resume,
                            education: resume.education.filter((x) => x.id !== edu.id),
                          })
                        }
                        className="text-xs font-bold text-rose-600 hover:underline"
                      >
                        Remove entry
                      </button>
                    </div>
                  ))}
                </div>

                {/* Certifications */}
                <div className="space-y-2.5 pt-3 border-t border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900">Certifications</h3>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newCert}
                      onChange={(e) => setNewCert(e.target.value)}
                      placeholder="e.g. AWS Solutions Architect Associate"
                      className="flex-1 min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newCert.trim()) return;
                        setResume({
                          ...resume,
                          certifications: [...resume.certifications, newCert.trim()],
                        });
                        setNewCert('');
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                    >
                      Add
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {resume.certifications.map((c, idx) => (
                      <span
                        key={`${c}-${idx}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-100 text-slate-800 text-xs font-semibold"
                      >
                        <span>{c}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setResume({
                              ...resume,
                              certifications: resume.certifications.filter((_, i) => i !== idx),
                            })
                          }
                          aria-label={`Remove ${c}`}
                        >
                          <X className="w-3.5 h-3.5 text-slate-500" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 4: Skills & Projects */}
            {stepIndex === 4 && (
              <div className="space-y-5">
                <div className="space-y-2.5">
                  <h2 className="text-base font-bold text-slate-900">Skills</h2>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newSkill}
                      onChange={(e) => setNewSkill(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (!newSkill.trim()) return;
                          setResume({ ...resume, skills: [...resume.skills, newSkill.trim()] });
                          setNewSkill('');
                        }
                      }}
                      placeholder="Add skill (e.g. Kubernetes)"
                      className="flex-1 min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newSkill.trim()) return;
                        setResume({ ...resume, skills: [...resume.skills, newSkill.trim()] });
                        setNewSkill('');
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                    >
                      Add
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {resume.skills.map((skill, idx) => (
                      <span
                        key={`${skill}-${idx}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-indigo-50 text-indigo-800 border border-indigo-100 text-xs font-bold"
                      >
                        <span>{skill}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setResume({
                              ...resume,
                              skills: resume.skills.filter((_, i) => i !== idx),
                            })
                          }
                          aria-label={`Remove ${skill}`}
                        >
                          <X className="w-3.5 h-3.5 text-indigo-500" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Projects */}
                <div className="space-y-3 pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">Projects</h3>
                    <button
                      type="button"
                      onClick={() =>
                        setResume({
                          ...resume,
                          projects: [
                            ...resume.projects,
                            {
                              id: `proj_${Date.now()}`,
                              name: '',
                              techStack: '',
                              link: '',
                              bullets: [''],
                            },
                          ],
                        })
                      }
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Project</span>
                    </button>
                  </div>

                  {resume.projects.map((proj, pIdx) => (
                    <div
                      key={proj.id}
                      className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          value={proj.name}
                          onChange={(e) => {
                            const updated = [...resume.projects];
                            updated[pIdx] = { ...proj, name: e.target.value };
                            setResume({ ...resume, projects: updated });
                          }}
                          placeholder="Project Name"
                          className="min-h-[42px] px-3 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200 bg-white"
                        />
                        <input
                          type="text"
                          value={proj.techStack}
                          onChange={(e) => {
                            const updated = [...resume.projects];
                            updated[pIdx] = { ...proj, techStack: e.target.value };
                            setResume({ ...resume, projects: updated });
                          }}
                          placeholder="Tech Stack (e.g. React, Python)"
                          className="min-h-[42px] px-3 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200 bg-white"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={proj.bullets.join('\n')}
                        onChange={(e) => {
                          const updated = [...resume.projects];
                          updated[pIdx] = { ...proj, bullets: e.target.value.split('\n') };
                          setResume({ ...resume, projects: updated });
                        }}
                        placeholder="Project description & results (one bullet per line)"
                        className="w-full p-2.5 text-base sm:text-xs rounded-xl border border-slate-200 bg-white"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setResume({
                            ...resume,
                            projects: resume.projects.filter((x) => x.id !== proj.id),
                          })
                        }
                        className="text-xs font-bold text-rose-600 hover:underline"
                      >
                        Remove project
                      </button>
                    </div>
                  ))}
                </div>

                {/* Preserved Custom Sections (e.g. Core Strength) */}
                {resume.customSections && resume.customSections.length > 0 && (
                  <div className="space-y-3 pt-4 border-t border-slate-100">
                    <h2 className="text-base font-bold text-slate-900">
                      Preserved Custom Sections ({resume.customSections.length})
                    </h2>
                    {resume.customSections.map((sec, sIdx) => (
                      <div key={sec.id} className="p-4 rounded-2xl border border-indigo-200 bg-indigo-50/30 space-y-2">
                        <input
                          type="text"
                          value={sec.heading}
                          onChange={(e) => {
                            const updated = [...(resume.customSections || [])];
                            updated[sIdx] = { ...sec, heading: e.target.value };
                            setResume({ ...resume, customSections: updated });
                          }}
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs font-bold rounded-xl border border-slate-200 bg-white"
                        />
                        <textarea
                          rows={3}
                          value={sec.items.join('\n')}
                          onChange={(e) => {
                            const updated = [...(resume.customSections || [])];
                            updated[sIdx] = { ...sec, items: e.target.value.split('\n') };
                            setResume({ ...resume, customSections: updated });
                          }}
                          className="w-full p-2.5 text-base sm:text-xs rounded-xl border border-slate-200 bg-white"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* STEP 5: Templates, Colors, Fonts, Section Order, Job-Match & Cover Letter */}
            {stepIndex === 5 && (
              <div className="space-y-6">
                {/* 5 Original Templates */}
                <div className="space-y-2.5">
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Layers className="w-4 h-4 text-indigo-600" />
                    <span>Choose Template (5 Original Layouts)</span>
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {TEMPLATE_OPTIONS.map((tpl) => {
                      const active = design.templateId === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => setDesign({ ...design, templateId: tpl.id })}
                          className={`text-left p-3.5 rounded-2xl border transition-all space-y-1 ${active
                            ? 'border-indigo-600 bg-indigo-50/70 shadow-xs'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                            }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-slate-900">{tpl.name}</span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-indigo-700">
                              {tpl.atsBadge}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 leading-snug">{tpl.tagline}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Color & Font Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
                  <div className="space-y-2">
                    <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                      <Palette className="w-4 h-4 text-indigo-600" />
                      Accent Color
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {COLOR_PRESETS.map((c) => (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => setDesign({ ...design, accentColor: c.hex })}
                          aria-label={`Select color ${c.name}`}
                          className={`min-w-[40px] min-h-[40px] px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${design.accentColor === c.hex
                            ? 'border-slate-900 ring-2 ring-indigo-200'
                            : 'border-slate-200'
                            }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full shrink-0"
                            style={{ backgroundColor: c.hex }}
                          />
                          <span>{c.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="rb-font-select"
                      className="text-xs font-bold text-slate-700 flex items-center gap-1.5"
                    >
                      <Type className="w-4 h-4 text-indigo-600" />
                      Font Family &amp; Spacing
                    </label>
                    <select
                      id="rb-font-select"
                      value={design.fontId}
                      onChange={(e) =>
                        setDesign({
                          ...design,
                          fontId: e.target.value as ResumeBuilderDesign['fontId'],
                        })
                      }
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-base sm:text-xs font-semibold outline-none focus:border-indigo-500"
                    >
                      {FONT_OPTIONS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['compact', 'balanced', 'airy'] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setDesign({ ...design, density: d })}
                          className={`min-h-[36px] px-2 py-1 rounded-xl border text-xs font-bold capitalize ${(design.density || 'balanced') === d
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                            }`}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Section Reorder & Show/Hide Controls */}
                <div className="space-y-2 pt-3 border-t border-slate-100">
                  <span className="text-xs font-bold text-slate-700 block">
                    Section Order &amp; Visibility (updates preview, PDF &amp; DOCX)
                  </span>
                  <div className="space-y-1.5">
                    {design.sectionOrder.map((sec, idx) => {
                      const isHidden = (design.hiddenSections || []).includes(sec);
                      return (
                        <div
                          key={sec}
                          className="flex items-center justify-between px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 gap-2"
                        >
                          <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={!isHidden}
                              onChange={(e) => {
                                const prev = design.hiddenSections || [];
                                const next = e.target.checked
                                  ? prev.filter((x) => x !== sec)
                                  : [...prev, sec];
                                setDesign({ ...design, hiddenSections: next });
                              }}
                            />
                            <span className={isHidden ? 'line-through text-slate-400' : ''}>
                              {idx + 1}. {SECTION_LABELS[sec]}
                            </span>
                          </label>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveSectionOrder(idx, -1)}
                              aria-label={`Move ${SECTION_LABELS[sec]} up`}
                              className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-40"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === design.sectionOrder.length - 1}
                              onClick={() => moveSectionOrder(idx, 1)}
                              aria-label={`Move ${SECTION_LABELS[sec]} down`}
                              className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-40"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Job-Match Keyword Score */}
                <div className="space-y-3 pt-4 border-t border-slate-200">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Target className="w-4 h-4 text-indigo-600" />
                      <span>ATS Job-Match Score</span>
                    </h3>
                    <span className="px-3 py-1 rounded-full text-xs font-black bg-indigo-50 text-indigo-700 border border-indigo-200">
                      {matchAnalysis.score} / 100
                    </span>
                  </div>

                  <textarea
                    rows={4}
                    value={targetJobDescription}
                    onChange={(e) => setTargetJobDescription(e.target.value)}
                    placeholder="Paste a target job description here to compare keywords, see missing skills, and review formatting tips..."
                    className="w-full p-3 text-base sm:text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none focus:border-indigo-500"
                  />

                  {matchAnalysis.matchingKeywords.length > 0 && (
                    <div className="space-y-1">
                      <span className="text-[11px] font-bold text-emerald-700 uppercase">
                        Matching Keywords ({matchAnalysis.matchingKeywords.length})
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {matchAnalysis.matchingKeywords.map((kw) => (
                          <span
                            key={kw}
                            className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-semibold"
                          >
                            ✓ {kw}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {matchAnalysis.missingKeywords.length > 0 && (
                    <div className="space-y-1">
                      <span className="text-[11px] font-bold text-amber-800 uppercase">
                        Missing Keywords (click to add to skills)
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {matchAnalysis.missingKeywords.map((kw) => (
                          <button
                            key={kw}
                            type="button"
                            onClick={() => {
                              if (!resume.skills.some((s) => s.toLowerCase() === kw.toLowerCase())) {
                                setResume({ ...resume, skills: [...resume.skills, kw] });
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[11px] font-bold"
                          >
                            + {kw}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {matchAnalysis.atsChecks.map((chk) => (
                      <div
                        key={chk.label}
                        className={`p-2 rounded-xl border text-[11px] font-semibold ${chk.ok
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                      >
                        {chk.ok ? '✓' : '•'} {chk.label}
                      </div>
                    ))}
                  </div>

                  {(matchAnalysis.hardSkillsMatched.length > 0 ||
                    matchAnalysis.softDomainMatched.length > 0) && (
                      <div className="text-[11px] text-slate-600 font-medium">
                        Hard skills matched:{' '}
                        <strong className="text-slate-900">
                          {matchAnalysis.hardSkillsMatched.length}/
                          {matchAnalysis.hardSkillsMatched.length + matchAnalysis.hardSkillsMissing.length}
                        </strong>{' '}
                        • Domain/soft matched:{' '}
                        <strong className="text-slate-900">
                          {matchAnalysis.softDomainMatched.length}/
                          {matchAnalysis.softDomainMatched.length + matchAnalysis.softDomainMissing.length}
                        </strong>{' '}
                        • Total words: <strong className="text-slate-900">{matchAnalysis.wordCount}</strong>
                      </div>
                    )}

                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                    <span className="text-[11px] font-bold text-slate-700 uppercase block">
                      Formatting &amp; Impact Tips
                    </span>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600">
                      {matchAnalysis.formattingTips.map((tip, idx) => (
                        <li key={idx}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Cover Letter Builder */}
                <div className="space-y-3 pt-4 border-t border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">Cover Letter Builder</h3>
                    <button
                      type="button"
                      onClick={generateCoverLetterDraft}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Auto-Draft from Resume</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      value={coverLetter.companyName}
                      onChange={(e) =>
                        setCoverLetter({ ...coverLetter, companyName: e.target.value })
                      }
                      placeholder="Target Company"
                      className="min-h-[42px] px-3 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200"
                    />
                    <input
                      type="text"
                      value={coverLetter.targetRole}
                      onChange={(e) =>
                        setCoverLetter({ ...coverLetter, targetRole: e.target.value })
                      }
                      placeholder="Target Role"
                      className="min-h-[42px] px-3 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200"
                    />
                    <input
                      type="text"
                      value={coverLetter.recipientName}
                      onChange={(e) =>
                        setCoverLetter({ ...coverLetter, recipientName: e.target.value })
                      }
                      placeholder="Recipient (e.g. Hiring Manager)"
                      className="min-h-[42px] px-3 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200"
                    />
                  </div>

                  <textarea
                    rows={6}
                    value={coverLetter.body}
                    onChange={(e) => setCoverLetter({ ...coverLetter, body: e.target.value })}
                    placeholder="Write or auto-draft your tailored cover letter..."
                    className="w-full p-3 text-base sm:text-xs rounded-xl border border-slate-200 leading-relaxed outline-none focus:border-indigo-500"
                  />

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(coverLetter.body || '');
                        setCopiedLetter(true);
                        setTimeout(() => setCopiedLetter(false), 2000);
                      }}
                      disabled={!coverLetter.body.trim()}
                      className="min-h-[40px] px-4 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {copiedLetter ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedLetter ? 'Copied!' : 'Copy Cover Letter'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Step Footer Navigation */}
            <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={stepIndex === 0}
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 disabled:opacity-40 touch-manipulation"
              >
                ← Previous
              </button>
              <button
                type="button"
                disabled={stepIndex === BUILDER_STEPS.length - 1}
                onClick={() => setStepIndex((i) => Math.min(BUILDER_STEPS.length - 1, i + 1))}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-40 touch-manipulation"
              >
                Next Step →
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT: Live Preview ("Original" vs "Edited Version" Tabs) */}
        <div
          className={`${mobileView === 'preview' ? 'block' : 'hidden'
            } lg:block lg:col-span-6 lg:sticky lg:top-20 space-y-3`}
        >
          {originalFile && (
            <div className="bg-white rounded-2xl border border-slate-200 p-2.5 shadow-xs space-y-2 print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-1" role="tablist" aria-label="Resume Preview Version">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={previewTab === 'original'}
                    onClick={() => setPreviewTab('original')}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${previewTab === 'original'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-700 hover:text-slate-900'
                      }`}
                  >
                    Original
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={previewTab === 'edited'}
                    onClick={() => setPreviewTab('edited')}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${previewTab === 'edited'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-700 hover:text-slate-900'
                      }`}
                  >
                    Edited Version
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <a
                    href={`/api/resume-builder/original/${encodeURIComponent(originalFile.fileId)}?download=1`}
                    download={originalFile.fileName}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Original</span>
                  </a>
                  <button
                    type="button"
                    disabled={deletingOriginal}
                    onClick={handleDeleteOriginalFile}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{deletingOriginal ? 'Deleting…' : 'Delete Original'}</span>
                  </button>
                </div>
              </div>

              {previewTab === 'edited' && (
                <p className="text-[11px] text-slate-600 px-1">
                  Template or text edits modify <strong>Edited Version</strong> only—your uploaded Original ({originalFile.fileName}) stays untouched.
                </p>
              )}
            </div>
          )}

          {originalFile && previewTab === 'original' ? (
            <div
              id="original-resume-preview"
              className="bg-white rounded-2xl border border-slate-200 shadow-md p-3 sm:p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pb-2 border-b border-slate-100">
                <span className="font-bold text-slate-900 truncate max-w-[240px] sm:max-w-xs">
                  {originalFile.fileName}
                </span>
                <div className="flex items-center gap-2">
                  <span className="uppercase text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    {originalFile.fileType}
                  </span>
                  <a
                    href={`/api/resume-builder/original/${encodeURIComponent(originalFile.fileId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-bold text-indigo-600 hover:underline inline-flex items-center gap-1"
                  >
                    <span>Open Original ↗</span>
                  </a>
                </div>
              </div>

              {originalFile.fileType === 'pdf' && (
                <div className="space-y-2">
                  <iframe
                    src={`/api/resume-builder/original/${encodeURIComponent(originalFile.fileId)}#view=FitH`}
                    title={`Original PDF: ${originalFile.fileName}`}
                    className="w-full h-[540px] sm:h-[780px] rounded-xl border border-slate-200 bg-slate-50"
                  />
                  <p className="text-[11px] text-slate-500">
                    Showing your exact uploaded PDF with original fonts, colors, layout, photo, and pages. If your mobile browser does not embed PDF inline, tap <strong>Open Original ↗</strong> or <strong>Download Original</strong>.
                  </p>
                </div>
              )}

              {(originalFile.fileType === 'jpg' || originalFile.fileType === 'png') && (
                <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50 p-2">
                  <img
                    src={`/api/resume-builder/original/${encodeURIComponent(originalFile.fileId)}`}
                    alt={`Original uploaded resume ${originalFile.fileName}`}
                    className="w-full h-auto max-w-full rounded-lg object-contain mx-auto"
                  />
                </div>
              )}

              {originalFile.fileType === 'docx' && (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>
                      Browsers cannot render Word (.docx) natively pixel-for-pixel, so we show a faithful preview preserving your document&apos;s paragraphs, colors, tables, and embedded images. Exact pagination or Word fonts may differ slightly—your untouched original <strong>{originalFile.fileName}</strong> is preserved for <strong>Download Original</strong> and applying.
                    </span>
                  </div>
                  {docxPreviewLoading ? (
                    <div className="py-10 text-center text-xs font-semibold text-slate-500">
                      Rendering faithful DOCX preview…
                    </div>
                  ) : (
                    <div
                      id="docx-faithful-preview"
                      className="p-4 sm:p-6 rounded-xl border border-slate-200 bg-white max-h-[760px] overflow-y-auto"
                      dangerouslySetInnerHTML={{
                        __html: docxPreviewHtml || '<p class="text-xs text-slate-500">Preview unavailable. Click Download Original above.</p>',
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          ) : (
            <ResumeTemplatePreview resume={resume} design={design} />
          )}
        </div>
      </div>

      {/* More Resume Tools External Directory */}
      <section
        className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-3 print:hidden"
        aria-labelledby="rb-more-tools-heading"
      >
        <div>
          <h2 id="rb-more-tools-heading" className="text-base font-bold text-slate-900">
            More resume tools
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 max-w-3xl">
            Independent third-party resume platforms for comparison. HELP U is not affiliated with or endorsed by these companies.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {EXTERNAL_RESUME_TOOLS.map((tool) => (
            <a
              key={tool.name}
              href={tool.url}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[64px] p-3.5 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-white hover:border-indigo-200 transition-all flex items-start justify-between gap-2 group"
            >
              <div>
                <span className="text-xs font-extrabold text-slate-900 group-hover:text-indigo-700 block">
                  {tool.name}
                </span>
                <span className="text-[11px] text-slate-600 leading-snug block mt-0.5">
                  {tool.focus}
                </span>
              </div>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600 shrink-0 mt-0.5" />
            </a>
          ))}
        </div>
      </section>

      {/* Privacy & Data Deletion Control */}
      <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs print:hidden">
        <div className="flex items-start gap-2.5 text-slate-700">
          <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
          <p>
            <strong>Your Data Control:</strong> Resume drafts, versions, and cover letters are strictly scoped to your account and never shared externally.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDeleteAllBuilderData}
          className="min-h-[44px] px-4 py-2 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 font-bold text-xs inline-flex items-center justify-center gap-1.5 shrink-0 touch-manipulation"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Delete Resume Builder Data</span>
        </button>
      </div>

      <ResumeImportModal
        isOpen={showImportModal}
        existingLabels={savedVersions.map((v) => v.label)}
        onClose={() => setShowImportModal(false)}
        onConfirmCreateVersion={handleConfirmImportedVersion}
      />
    </div>
  );
}
