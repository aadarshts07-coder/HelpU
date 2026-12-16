'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Briefcase,
  Layers,
  CheckSquare,
} from 'lucide-react';

const MOBILE_TABS = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/jobs', label: 'Jobs', icon: Briefcase },
  { href: '/resume-builder', label: 'Builder', icon: Layers },
  { href: '/tracker', label: 'Apps', icon: CheckSquare },
];

export default function MobileBottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Mobile Primary Navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-4 items-stretch max-w-lg mx-auto px-1">
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive =
            pathname === tab.href ||
            (tab.href === '/jobs' && pathname === '/search') ||
            pathname.startsWith(`${tab.href}/`);

          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[52px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl text-[11px] font-semibold transition-all active:scale-95 touch-manipulation outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${isActive
                ? 'text-indigo-600 font-bold'
                : 'text-slate-500 hover:text-slate-800'
                }`}
            >
              <span
                className={`flex items-center justify-center w-10 h-7 rounded-full transition-colors ${isActive ? 'bg-indigo-50 text-indigo-600' : 'text-slate-500'
                  }`}
              >
                <Icon className="w-5 h-5" />
              </span>
              <span className="truncate max-w-full leading-none">{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
