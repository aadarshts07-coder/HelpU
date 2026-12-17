import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const PROJECT_ROOT = process.cwd();

/**
 * Compiles the TypeScript project modules we need into a temporary directory
 * using the installed TypeScript compiler so `node --test` tests the real source files.
 */
function loadTsModules() {
  const outDir = fs.mkdtempSync(path.join(PROJECT_ROOT, '.tmp-careers-test-'));
  const entryFiles = [
    'lib/countries.ts',
    'lib/portals/utils.ts',
    'lib/portals/freehire.ts',
    'lib/pipeline/aggregator.ts',
    'lib/careers/types.ts',
    'lib/careers/companies.ts',
    'lib/careers/politeness.ts',
    'lib/careers/sanitizer.ts',
    'lib/careers/adapters/workday.ts',
    'lib/careers/adapters/greenhouseLever.ts',
    'lib/careers/adapters/genericCareerPage.ts',
    'lib/careers/aggregator.ts',
  ].map((rel) => path.join(PROJECT_ROOT, rel));

  const compilerOptions = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    esModuleInterop: true,
    allowSyntheticDefaultImports: true,
    skipLibCheck: true,
    baseUrl: PROJECT_ROOT,
    paths: {
      '@/*': ['./*'],
    },
    outDir,
    rootDir: PROJECT_ROOT,
  };

  const program = ts.createProgram(entryFiles, compilerOptions);
  const emitResult = program.emit();
  const diagnostics = ts
    .getPreEmitDiagnostics(program)
    .concat(emitResult.diagnostics)
    .filter((d) => d.category === ts.DiagnosticCategory.Error);

  if (diagnostics.length > 0) {
    const formatted = diagnostics
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
      .join('\n');
    throw new Error(`TypeScript compile errors for tests:\n${formatted}`);
  }

  // Rewrite `@/` requires in emitted CJS files so Node resolves inside outDir cleanly
  const patchRequires = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        patchRequires(full);
      } else if (entry.name.endsWith('.js')) {
        let code = fs.readFileSync(full, 'utf8');
        code = code.replace(/require\((['"])@\/([^'"]+)\1\)/g, (_, quote, target) => {
          const absTarget = path.join(outDir, target).replace(/\\/g, '\\\\');
          return `require(${quote}${absTarget}${quote})`;
        });
        fs.writeFileSync(full, code, 'utf8');
      }
    }
  };
  patchRequires(outDir);

  return {
    outDir,
    companies: require(path.join(outDir, 'lib/careers/companies.js')),
    sanitizer: require(path.join(outDir, 'lib/careers/sanitizer.js')),
    workday: require(path.join(outDir, 'lib/careers/adapters/workday.js')),
    ghLever: require(path.join(outDir, 'lib/careers/adapters/greenhouseLever.js')),
    generic: require(path.join(outDir, 'lib/careers/adapters/genericCareerPage.js')),
    aggregator: require(path.join(outDir, 'lib/careers/aggregator.js')),
  };
}

const mods = loadTsModules();
const { companies, sanitizer, workday, ghLever, generic, aggregator } = mods;

test.after(() => {
  fs.rmSync(mods.outDir, { recursive: true, force: true });
});

test('Workday adapter normalizes mocked CXS posting & detail JSON cleanly', () => {
  const redHat = companies.COMPANIES.find((c) => c.id === 'redhat');
  assert.ok(redHat, 'Red Hat must exist in company registry');

  const normalized = workday.normalizeWorkdayPosting(
    {
      title: 'Senior Kubernetes Platform Engineer',
      externalPath: '/job/Raleigh-NC/Senior-Kubernetes-Platform-Engineer_R-1042',
      locationsText: 'Remote - India',
      postedOn: 'Posted 3 Days Ago',
    },
    redHat,
    {
      jobPostingInfo: {
        id: 'R-1042',
        title: 'Senior Kubernetes Platform Engineer',
        location: 'Bengaluru, India (Remote)',
        jobDescription:
          '<p>Build OpenShift with <strong>Kubernetes</strong>, <strong>Go</strong>, <strong>Linux</strong>, and <strong>Docker</strong> on AWS.</p>',
        externalUrl:
          'https://redhat.wd5.myworkdayjobs.com/en-US/Jobs/job/Senior-Kubernetes-Platform-Engineer_R-1042',
      },
    }
  );

  assert.equal(normalized.company, 'Red Hat');
  assert.equal(normalized._source, 'workday');
  assert.equal(normalized.workMode, 'remote');
  assert.equal(normalized.isOfficialCareersSite, true);
  assert.ok(normalized.skills.includes('Kubernetes'));
  assert.ok(normalized.skills.includes('Docker'));
  assert.ok(normalized.skills.includes('AWS'));

  const pub = sanitizer.toPublic(normalized);
  assert.equal(pub.sourceBadge, 'Official Careers Site');
  assert.ok(pub.applyUrl.startsWith('https://www.redhat.com/en/jobs'));
  assert.deepEqual(sanitizer.findLeakedPlatformTerms(pub), []);
});

test('Greenhouse and Lever adapters normalize mocked responses & canonicalize employer links', () => {
  const stripe = companies.COMPANIES.find((c) => c.id === 'stripe');
  const netflix = companies.COMPANIES.find((c) => c.id === 'netflix');

  const ghJob = ghLever.normalizeGreenhouseJob(
    {
      id: 987654,
      title: 'Staff Backend Engineer, Payments',
      location: { name: 'Bengaluru / Hybrid' },
      updated_at: '2026-12-10T10:00:00Z',
      absolute_url: 'https://stripe.com/jobs/search?gh_jid=987654',
      content: '&lt;p&gt;Scale distributed TypeScript, Go, SQL and Microservices systems.&lt;/p&gt;',
    },
    stripe
  );

  assert.equal(ghJob._source, 'greenhouse');
  assert.equal(ghJob.workMode, 'hybrid');
  assert.ok(ghJob.skills.includes('TypeScript'));
  assert.ok(ghJob.skills.includes('Microservices'));

  const leverJob = ghLever.normalizeLeverJob(
    {
      id: 'lev_abc',
      text: 'Senior Cloud Security Engineer',
      hostedUrl: 'https://jobs.lever.co/netflix/lev_abc',
      applyUrl: 'https://jobs.lever.co/netflix/lev_abc/apply',
      descriptionPlain: 'Lead AWS Cybersecurity and Python automation initiatives.',
      categories: { location: 'Los Gatos, CA', commitment: 'Full-time' },
    },
    netflix
  );

  assert.equal(leverJob._source, 'lever');
  assert.ok(leverJob.skills.includes('AWS'));
  assert.ok(leverJob.skills.includes('Cybersecurity'));

  const pubGh = sanitizer.toPublic(ghJob);
  const pubLever = sanitizer.toPublic(leverJob);

  assert.equal(pubGh.sourceBadge, 'Official Careers Site');
  assert.ok(pubGh.applyUrl.startsWith('https://stripe.com/jobs/search?q='));
  assert.equal(pubLever.sourceBadge, 'Official Careers Site');
  assert.ok(pubLever.applyUrl.startsWith('https://jobs.netflix.com/search?q='));

  assert.deepEqual(sanitizer.findLeakedPlatformTerms(pubGh), []);
  assert.deepEqual(sanitizer.findLeakedPlatformTerms(pubLever), []);
});

test('Generic career-page adapter normalizes JSON-LD HTML, Cisco widgets, Bosch, and Pricol', () => {
  const genericCompany = {
    id: 'acme',
    name: 'Acme Robotics',
    type: 'generic-portal',
    officialDomain: 'acmerobotics.com',
    careersUrl: 'https://acmerobotics.com/careers',
    config: {},
  };

  const sampleHtml = `
    <html><head>
      <script type="application/ld+json">
      {
        "@type": "JobPosting",
        "title": "Embedded Firmware Engineer",
        "description": "<p>Develop RTOS and C++ embedded systems with Linux.</p>",
        "datePosted": "2026-12-01",
        "url": "https://acmerobotics.com/careers/embedded-1",
        "jobLocation": {
          "address": { "addressLocality": "Coimbatore", "addressRegion": "TN", "addressCountry": "IN" }
        }
      }
      </script>
    </head><body></body></html>
  `;

  const ldJobs = generic.extractJsonLdJobsFromHtml(
    sampleHtml,
    genericCompany,
    'https://acmerobotics.com/careers'
  );
  assert.equal(ldJobs.length, 1);
  assert.equal(ldJobs[0].title, 'Embedded Firmware Engineer');
  assert.equal(ldJobs[0].location, 'Coimbatore, TN, IN');
  assert.ok(ldJobs[0].skills.includes('Embedded Systems'));
  assert.deepEqual(sanitizer.findLeakedPlatformTerms(sanitizer.toPublic(ldJobs[0])), []);

  // Cisco widget normalization maps Workday applyUrl -> canonical Cisco domain URL
  const cisco = companies.COMPANIES.find((c) => c.id === 'cisco');
  const ciscoJob = generic.normalizeCiscoWidgetJob(
    {
      title: 'Network Software Engineer',
      location: 'Bengaluru, India',
      jobSeqNo: 'CISCISGLOBAL2026383EXTERNALENGLOBAL',
      applyUrl: 'https://cisco.wd5.myworkdayjobs.com/Cisco_Careers/job/Network-Engineer',
      descriptionTeaser: 'Work on Python, Linux, TCP/IP Networking and Kubernetes.',
    },
    cisco
  );
  const pubCisco = sanitizer.toPublic(ciscoJob);
  assert.equal(
    pubCisco.applyUrl,
    'https://careers.cisco.com/global/en/job/CISCISGLOBAL2026383EXTERNALENGLOBAL'
  );
  assert.equal(pubCisco.sourceBadge, 'Official Careers Site');
  assert.deepEqual(sanitizer.findLeakedPlatformTerms(pubCisco), []);

  // Bosch normalization hides SmartRecruiters
  const bosch = companies.COMPANIES.find((c) => c.id === 'bosch');
  const boschJob = generic.normalizeBoschPosting(
    { id: 'b1', name: 'Automotive Software Architect', location: { city: 'Coimbatore', country: 'IN' } },
    bosch,
    '<p>Experience with AUTOSAR, C++, Python and Embedded Systems.</p>',
    'https://jobs.smartrecruiters.com/BoschGroup/b1'
  );
  const pubBosch = sanitizer.toPublic(boschJob);
  assert.equal(pubBosch.applyUrl, 'https://www.bosch.com/careers/');
  assert.deepEqual(sanitizer.findLeakedPlatformTerms(pubBosch), []);

  // Pricol WP normalization keeps canonical pricol.com URL
  const pricol = companies.COMPANIES.find((c) => c.id === 'pricol');
  const pricolJob = generic.normalizePricolJob(
    {
      id: 42,
      title: { rendered: 'Embedded Systems Engineer &#8211; EV Cluster' },
      content: { rendered: '<p>CAN bus firmware and Embedded systems development.</p>' },
      link: 'https://pricol.com/jobs/embedded-systems-engineer/',
    },
    pricol
  );
  const pubPricol = sanitizer.toPublic(pricolJob);
  assert.equal(pubPricol.applyUrl, 'https://pricol.com/jobs/embedded-systems-engineer/');
  assert.equal(pubPricol.sourceBadge, 'Official Careers Site');
  assert.deepEqual(sanitizer.findLeakedPlatformTerms(pubPricol), []);
});

test('Deduplication hashes company + title + location and prefers direct company portal', () => {
  const platformVersion = {
    id: 'remoteok_123',
    title: 'Software Engineer',
    company: 'Cisco',
    location: 'Bangalore, India',
    workMode: 'onsite',
    work_mode: 'onsite',
    type: 'job',
    job_type: 'job',
    description: 'Platform snippet found on Remote OK.',
    skills: ['Python'],
    requirements: ['Python'],
    postedAt: '2026-12-01T00:00:00Z',
    posted_at: '2026-12-01T00:00:00Z',
    applyUrl: 'https://remoteok.com/remote-jobs/123',
    url: 'https://remoteok.com/remote-jobs/123',
    isOfficialCareersSite: false,
    experience_level: 'Mid',
    salary_or_stipend: 'Not disclosed',
    _source: 'Remote OK',
    _internalMeta: { originKind: 'job_platform' },
  };

  const directVersion = {
    ...platformVersion,
    id: 'cisco_999',
    description: 'Official Cisco description mentioning Python, Kubernetes, and Docker.',
    applyUrl: 'https://careers.cisco.com/global/en/job/CISCISGLOBAL999EXTERNALENGLOBAL',
    url: 'https://careers.cisco.com/global/en/job/CISCISGLOBAL999EXTERNALENGLOBAL',
    isOfficialCareersSite: true,
    officialCareersBadge: 'Official Careers Site',
    _source: 'cisco-widgets',
    _internalMeta: { originKind: 'company_portal' },
  };

  // Regardless of ordering, deduplicateCareerJobs must prefer the direct company-portal copy
  const dedupedA = aggregator.deduplicateCareerJobs([platformVersion, directVersion]);
  const dedupedB = aggregator.deduplicateCareerJobs([directVersion, platformVersion]);

  assert.equal(dedupedA.length, 1);
  assert.equal(dedupedB.length, 1);
  assert.equal(dedupedA[0].applyUrl, directVersion.applyUrl);
  assert.equal(dedupedB[0].isOfficialCareersSite, true);

  const pub = sanitizer.toPublic(dedupedA[0]);
  assert.equal(pub.sourceBadge, 'Official Careers Site');
  assert.deepEqual(sanitizer.findLeakedPlatformTerms(pub), []);
});

test('Sanitizer strips _source and ensures zero leaked platform/ATS terms across jobs and tracker records', () => {
  const dirtyJob = {
    id: 'freehire_greenhouse_1',
    title: 'Backend Engineer',
    company: 'Unknown Startup',
    location: 'Remote',
    workMode: 'remote',
    work_mode: 'remote',
    type: 'job',
    job_type: 'job',
    description:
      'Posted on FreeHire, Greenhouse, Lever, Workday, SmartRecruiters, Remote OK, and Remotive.',
    skills: ['Node.js', 'Greenhouse'],
    requirements: ['Applied via Arbeitnow or The Muse'],
    postedAt: '2026-12-10T00:00:00Z',
    posted_at: '2026-12-10T00:00:00Z',
    applyUrl: 'https://boards.greenhouse.io/unknown/jobs/12345',
    url: 'https://boards.greenhouse.io/unknown/jobs/12345',
    source: 'Greenhouse',
    _source: 'freehire',
    _internalMeta: { originKind: 'job_platform', portalId: 'greenhouse', tenant: 'unknown' },
    experience_level: 'Mid',
    salary_or_stipend: 'Not disclosed',
  };

  const sanitized = sanitizer.toPublic(dirtyJob);
  assert.equal('_source' in sanitized, false);
  assert.equal('_internalMeta' in sanitized, false);
  assert.equal('source' in sanitized, false);
  assert.equal(sanitized.sourceBadge, null);
  assert.ok(sanitized.applyUrl.startsWith('/api/jobs/redirect?id=job_'));
  assert.deepEqual(sanitizer.findLeakedPlatformTerms(sanitized), []);

  const dirtyTracker = {
    id: 'app_1',
    jobTitle: 'Backend Engineer',
    company: 'Cisco',
    portal: 'cisco',
    applyUrl: 'https://cisco.wd5.myworkdayjobs.com/job_998877',
    statusReason: 'Opened external Workday / Greenhouse form',
    notes: 'Found on FreeHire and Remote OK',
    requiresFollowAttribution: true,
  };
  const cleanTracker = sanitizer.sanitizeApplicationForPublic(dirtyTracker);
  assert.equal(cleanTracker.sourceBadge, 'Official Careers Site');
  assert.equal('portal' in cleanTracker, false);
  assert.equal('requiresFollowAttribution' in cleanTracker, false);
  assert.deepEqual(sanitizer.findLeakedPlatformTerms(cleanTracker), []);
});

test('Dynamic company filter builder produces sorted unique employers with zero platform names', () => {
  const sampleJobs = [
    { company: 'Cisco' },
    { company: 'Bosch' },
    { company: 'Pricol' },
    { company: 'Cisco' },
    { company: 'Red Hat' },
    { company: 'Stripe' },
  ];

  const facets = aggregator.getEmployerFacets(sampleJobs);
  assert.deepEqual(facets, ['Bosch', 'Cisco', 'Pricol', 'Red Hat', 'Stripe']);
  assert.deepEqual(sanitizer.findLeakedPlatformTerms(facets), []);
});
