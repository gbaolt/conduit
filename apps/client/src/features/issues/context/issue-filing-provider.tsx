'use client';

import { createContext, type ReactNode, use, useMemo, useState } from 'react';

import { IssueComposerDialog } from '../components/dialogs/issue-composer-dialog';
import type { IssueComposerSource } from '../components/dialogs/use-issue-composer';

type IssueFilingValue = {
  open: (source: IssueComposerSource) => void;
  close: () => void;
};

const IssueFilingContext = createContext<IssueFilingValue | null>(null);

export function IssueFilingProvider({ children }: { children: ReactNode }) {
  const [source, setSource] = useState<IssueComposerSource | null>(null);
  const value = useMemo<IssueFilingValue>(
    () => ({ open: setSource, close: () => setSource(null) }),
    []
  );

  return (
    <IssueFilingContext.Provider value={value}>
      {children}
      {source && (
        <IssueComposerDialog
          key={source.messageId}
          open
          onOpenChange={(open) => {
            if (!open) setSource(null);
          }}
          source={source}
        />
      )}
    </IssueFilingContext.Provider>
  );
}

export function useIssueFiling() {
  return use(IssueFilingContext);
}
