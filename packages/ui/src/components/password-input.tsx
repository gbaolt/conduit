'use client';

import { inputClassName } from '@conduit/ui/components/input';
import { cn } from '@conduit/ui/lib/utils';
import { PasswordInputControl as Control } from '@ui-sdk/react/password-input';
import type { ComponentProps } from 'react';

export {
  PasswordInput,
  PasswordInputToggle,
} from '@ui-sdk/react/password-input';

export function PasswordInputControl({
  className,
  ...props
}: ComponentProps<typeof Control>) {
  return <Control className={cn(inputClassName, className)} {...props} />;
}
