// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { WorkspaceSplashMeter } from '@/features/workspace/components/workspace-splash';

import { AttachmentProgress } from '../attachment';

afterEach(cleanup);

it('reports both meters as percentages', () => {
  render(
    <>
      <AttachmentProgress progress={0.42} />
      <WorkspaceSplashMeter progress={73} />
    </>
  );
  expect(
    screen
      .getByRole('progressbar', { name: 'Uploading' })
      .getAttribute('aria-valuenow')
  ).toBe('42');
  expect(
    screen
      .getByRole('progressbar', { name: 'Loading progress' })
      .getAttribute('aria-valuenow')
  ).toBe('73');
});
