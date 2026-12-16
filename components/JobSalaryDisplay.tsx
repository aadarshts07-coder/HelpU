'use client';

import React from 'react';
import { Info } from 'lucide-react';
import { convertSalaryToInr, NormalizedSalaryInfo } from '@/lib/currency';

interface JobSalaryDisplayProps {
  salaryInr?: NormalizedSalaryInfo | null;
  rawSalary?: string | null;
  variant?: 'card' | 'detail' | 'table';
  showDisclaimerInline?: boolean;
}

export default function JobSalaryDisplay({
  salaryInr,
  rawSalary,
  variant = 'card',
  showDisclaimerInline = false,
}: JobSalaryDisplayProps) {
  const info: NormalizedSalaryInfo =
    salaryInr || convertSalaryToInr({ raw: rawSalary || '' }, null);

  if (info.status === 'undisclosed') {
    return (
      <span className="inline-flex items-center text-[11px] font-medium text-slate-500">
        Salary not disclosed
      </span>
    );
  }

  if (info.status === 'unknown_currency') {
    return (
      <span
        className="inline-flex items-center text-xs font-semibold text-slate-700"
        title="Currency was not explicitly specified by the source; showing original text unchanged."
      >
        {info.inrHeadline}
      </span>
    );
  }

  const isDetail = variant === 'detail';
  const showDisclaimer = showDisclaimerInline || isDetail;

  return (
    <div
      className={`flex flex-col ${
        variant === 'table' ? 'gap-0.5 text-left' : 'gap-0.5'
      }`}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span
          className={`font-bold text-emerald-700 ${
            isDetail ? 'text-sm' : 'text-xs'
          }`}
        >
          {info.inrHeadline}
        </span>

        {info.inrMonthlySubtext && (
          <span className="text-[11px] font-semibold text-emerald-600/90">
            ({info.inrMonthlySubtext})
          </span>
        )}
      </div>

      {info.originalLine && (
        <div className="flex items-center gap-1 text-[11px] text-slate-500">
          <span>{info.originalLine}</span>
          {info.disclaimer && !showDisclaimer && (
            <span title={info.disclaimer} aria-label={info.disclaimer} className="inline-flex text-slate-400 cursor-help">
              <Info className="w-3 h-3" />
            </span>
          )}
        </div>
      )}

      {showDisclaimer && info.disclaimer && (
        <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
          {info.disclaimer}
        </p>
      )}
    </div>
  );
}
