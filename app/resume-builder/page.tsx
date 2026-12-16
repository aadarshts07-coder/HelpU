'use client';

import React from 'react';
import Sidebar from '@/components/Sidebar';
import PageSlotReveal from '@/components/PageSlotReveal';
import ResumeBuilderClient from '@/components/ResumeBuilderClient';

export default function ResumeBuilderPage() {
  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] lg:min-h-[calc(100dvh-4rem)]">
      <Sidebar />

      <PageSlotReveal pageTitle="Resume Builder">
        <main className="flex-1 w-full min-w-0 p-4 sm:p-6 lg:p-10 max-w-7xl mx-auto">
          <ResumeBuilderClient />
        </main>
      </PageSlotReveal>
    </div>
  );
}
