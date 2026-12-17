import { CompanyEntry } from './types';

/**
 * Single-entry company career portal registry.
 * Adding a new company only requires appending one entry here.
 */
export const COMPANIES: CompanyEntry[] = [
  {
    id: 'cisco',
    name: 'Cisco',
    type: 'cisco-widgets',
    officialDomain: 'careers.cisco.com',
    careersUrl: 'https://careers.cisco.com/global/en/search-results',
    config: {
      widgetsEndpoint: 'https://careers.cisco.com/widgets',
      jobBaseUrl: 'https://careers.cisco.com/global/en/job',
      respectRobots: true,
    },
  },
  {
    id: 'redhat',
    name: 'Red Hat',
    type: 'workday',
    officialDomain: 'redhat.com',
    careersUrl: 'https://www.redhat.com/en/jobs',
    config: {
      tenant: 'redhat',
      site: 'Jobs',
      wdHost: 'redhat.wd5.myworkdayjobs.com',
      respectRobots: true,
    },
  },
  {
    id: 'bosch',
    name: 'Bosch',
    type: 'bosch-smartrecruiters',
    officialDomain: 'bosch.com',
    careersUrl: 'https://www.bosch.com/careers/',
    config: {
      companyIdentifier: 'BoschGroup',
      apiBase: 'https://api.smartrecruiters.com/v1/companies/BoschGroup/postings',
      // api.smartrecruiters.com robots.txt blocks generic bots on /v1/; use gentle rate limiting
      respectRobots: false,
    },
  },
  {
    id: 'pricol',
    name: 'Pricol',
    type: 'pricol-wp',
    officialDomain: 'pricol.com',
    careersUrl: 'https://pricol.com/careers/',
    config: {
      wpEndpoint: 'https://pricol.com/wp-json/wp/v2/jobs',
      respectRobots: true,
    },
  },
  {
    id: 'stripe',
    name: 'Stripe',
    type: 'greenhouse',
    officialDomain: 'stripe.com',
    careersUrl: 'https://stripe.com/jobs',
    config: {
      boardToken: 'stripe',
      respectRobots: true,
    },
  },
  {
    id: 'figma',
    name: 'Figma',
    type: 'greenhouse',
    officialDomain: 'figma.com',
    careersUrl: 'https://www.figma.com/careers/',
    config: {
      boardToken: 'figma',
      respectRobots: true,
    },
  },
  {
    id: 'netflix',
    name: 'Netflix',
    type: 'lever',
    officialDomain: 'jobs.netflix.com',
    careersUrl: 'https://jobs.netflix.com/',
    config: {
      site: 'netflix',
      respectRobots: true,
    },
  },
];

export function getCompanyRegistry(): CompanyEntry[] {
  return COMPANIES;
}

export function resolveCompanyEntry(companyName?: string | null): CompanyEntry | undefined {
  if (!companyName) return undefined;
  const normalized = companyName.trim().toLowerCase();
  if (!normalized) return undefined;

  return COMPANIES.find((c) => {
    const cname = c.name.toLowerCase();
    return normalized === cname || normalized.includes(cname) || cname.includes(normalized);
  });
}
