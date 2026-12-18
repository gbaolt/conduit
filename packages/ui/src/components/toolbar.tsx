'use client';

import { Button } from '@conduit/ui/components/button';
import { ToolbarButton as ToolbarButtonPrimitive } from '@ui-sdk/react/toolbar';
import type { ComponentProps } from 'react';

export { Toolbar } from '@ui-sdk/react/toolbar';

export function ToolbarButton(props: ComponentProps<typeof Button>) {
  return <ToolbarButtonPrimitive render={<Button {...props} />} />;
}
