import type { NormalizedSalaryInfo } from '@/lib/currency';

export type CompanyPortalType =
  | 'cisco-widgets'
  | 'workday'
  | 'bosch-smartrecruiters'
  | 'pricol-wp'
  | 'greenhouse'
  | 'lever'
  | 'generic-portal';

export interface CompanyEntry {
  id: string;
  name: string;
  type: CompanyPortalType;
  officialDomain: string;
  careersUrl: string;
  /** Adapter-specific internal configuration (never exposed to clients) */
  config: {
    widgetsEndpoint?: string;
    jobBaseUrl?: string;
    tenant?: string;
    site?: string;
    wdHost?: string;
    boardToken?: string;
    companyIdentifier?: string;
    apiBase?: string;
    wpEndpoint?: string;
    searchEndpoint?: string;
    requiresPlaywrightFallback?: boolean;
    respectRobots?: boolean;
  };
}

export type CareerWorkMode = 'remote' | 'hybrid' | 'onsite';
export type CareerExperienceLevel = 'Intern' | 'Entry' | 'Mid' | 'Senior';
export type CareerJobType = 'job' | 'internship' | 'fulltime' | 'parttime' | 'contract';

export interface CareerInternalMeta {
  originKind: 'company_portal' | 'job_platform';
  rawApplyUrl?: string;
  canonicalEmployerUrl?: string;
  portalId?: string;
  jobSeqNo?: string;
  fetchedAt?: string;
}

export interface CareerJob {
  id: string;
  title: string;
  company: string;
  location: string;
  country?: string;
  state?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  distance_km?: number;
  workMode: CareerWorkMode;
  work_mode: CareerWorkMode;
  type: 'job' | 'internship';
  job_type: CareerJobType;
  description: string;
  skills: string[];
  requirements: string[];
  tags?: string[];
  postedAt: string;
  posted_at: string;
  applyUrl: string;
  url: string;
  isOfficialCareersSite: boolean;
  officialCareersBadge?: 'Official Careers Site' | null;
  canAutoSubmit?: boolean;
  requiresManualAction?: boolean;
  experience_level: CareerExperienceLevel;
  salary_or_stipend: string;
  salary_currency?: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_period?: string | null;
  salary_inr?: NormalizedSalaryInfo;
  is_paid?: boolean | null;
  duration?: string | null;
  /** Strictly internal source tag — MUST NEVER leave backend via API JSON */
  _source: string;
  /** Strictly internal metadata — stripped by toPublic() */
  _internalMeta?: CareerInternalMeta;
}

export interface PublicCareerJob {
  id: string;
  title: string;
  company: string;
  location: string;
  country?: string;
  state?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  distance_km?: number;
  workMode: CareerWorkMode;
  work_mode: CareerWorkMode;
  type: 'job' | 'internship';
  job_type: CareerJobType;
  description: string;
  skills: string[];
  requirements: string[];
  tags?: string[];
  postedAt: string;
  posted_at: string;
  applyUrl: string;
  url: string;
  isOfficialCareersSite: boolean;
  sourceBadge: 'Official Careers Site' | null;
  officialCareersBadge: 'Official Careers Site' | null;
  canAutoSubmit?: boolean;
  requiresManualAction?: boolean;
  experience_level: CareerExperienceLevel;
  salary_or_stipend: string;
  salary_currency?: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_period?: string | null;
  salary_inr?: NormalizedSalaryInfo;
  is_paid?: boolean | null;
  duration?: string | null;
}

export interface CareerSearchOptions {
  query?: string;
  company?: string;
  skill?: string;
  workMode?: string;
  location?: string;
  country?: string;
  minMatch?: number;
  forceRefresh?: boolean;
  limit?: number;
}
