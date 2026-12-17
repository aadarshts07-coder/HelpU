/**
 * Centralized Brand Configuration for HELP U / helpu.ai
 * All user-facing brand labels and text must reference this config.
 */
export const BRAND = {
  name: 'helpu.ai',
  displayName: 'HELP U',
  fullBrand: 'HELP U – helpu.ai',
  tagline: 'AI Auto Apply',
  portalName: 'helpu.ai Global Careers Index',
  jobsLabel: 'helpu.ai Jobs',
  atsLabel: 'Official Careers Site',
  liveDataLabel: 'helpu.ai live job data',
  searchPlaceholder: 'Search jobs & internships (Cisco, Red Hat, Bosch, Pricol)…',
  mobilePlaceholder: 'Search jobs & internships…',
  dropdownHeader: 'helpu.ai live job data',
  liveSuggestionsLabel: 'helpu.ai Live Suggestions',
  livePostingsLabel: 'Live Postings on helpu.ai',
  dropdownFooter: 'Direct employer career portals + global opportunities',
  poweredBy: 'helpu.ai',
} as const;

/**
 * Neutralizes internal portal source identifiers so third-party platform and
 * ATS names are never exposed in user-facing text.
 */
export function getPortalSourceLabel(sourceId: string): string {
  const norm = (sourceId || '').toLowerCase().trim();
  switch (norm) {
    case 'cisco':
    case 'cisco-widgets':
    case 'redhat':
    case 'bosch':
    case 'bosch-smartrecruiters':
    case 'pricol':
    case 'pricol-wp':
    case 'workday':
    case 'greenhouse':
    case 'lever':
    case 'generic-portal':
    case 'company-portal':
    case 'direct career page':
    case 'official careers site':
      return 'Official Careers Site';
    default:
      return '';
  }
}
