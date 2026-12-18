'use client';

import {
  createInputOTPController,
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from '@conduit/ui/components/input-otp';
import type { ReactNode } from 'react';
import { Activity, useState } from 'react';

import { useMediaQuery } from '@/hooks/use-media-query';

import type { FormControlFn } from './form-base';
import { FormBase } from './form-base';

export const FormInputOTP: FormControlFn<{
  children?: ReactNode;
  fieldClassName?: string;
}> = ({ children, fieldClassName, ...props }) => {
  const isMobile = useMediaQuery('(max-width: 556px)');
  // The root is a div, so react-hook-form gets the controller, whose focus()
  // moves focus to the hidden native input when validation fails.
  const [controller] = useState(createInputOTPController);

  return (
    <FormBase fieldClassName={fieldClassName} {...props}>
      {({ onChange, ref, ...field }) => (
        <div className="flex w-full flex-col items-center gap-2.5">
          <InputOTP
            {...field}
            ref={(node) => ref(node && controller)}
            controller={controller}
            onValueChange={onChange}
            maxLength={6}
            pattern="digits"
            className="justify-center"
          >
            <Activity mode={isMobile ? 'visible' : 'hidden'}>
              <InputOTPGroup className="input-otp-group">
                <InputOTPSlot index={0} className="size-12 text-xl" />
                <InputOTPSlot index={1} className="size-12 text-xl" />
                <InputOTPSlot index={2} className="size-12 text-xl" />
                <InputOTPSlot index={3} className="size-12 text-xl" />
                <InputOTPSlot index={4} className="size-12 text-xl" />
                <InputOTPSlot index={5} className="size-12 text-xl" />
              </InputOTPGroup>
            </Activity>

            <Activity mode={isMobile ? 'hidden' : 'visible'}>
              <InputOTPGroup className="input-otp-group">
                <InputOTPSlot index={0} className="input-otp-slot" />
                <InputOTPSlot index={1} className="input-otp-slot" />
              </InputOTPGroup>
              <InputOTPSeparator className="mx-2" />
              <InputOTPGroup className="input-otp-group">
                <InputOTPSlot index={2} className="input-otp-slot" />
                <InputOTPSlot index={3} className="input-otp-slot" />
              </InputOTPGroup>
              <InputOTPSeparator className="mx-2" />
              <InputOTPGroup className="input-otp-group">
                <InputOTPSlot index={4} className="input-otp-slot" />
                <InputOTPSlot index={5} className="input-otp-slot" />
              </InputOTPGroup>
            </Activity>
          </InputOTP>
          {children}
        </div>
      )}
    </FormBase>
  );
};
