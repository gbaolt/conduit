import {
  PasswordInput,
  PasswordInputControl,
} from '@conduit/ui/components/password-input';

import { FormBase, type FormControlFn } from './form-base';

export const FormPasswordInput: FormControlFn<{
  autoComplete: 'current-password' | 'new-password';
  placeholder?: string;
}> = ({ autoComplete, placeholder, fieldClassName, ...props }) => (
  <FormBase {...props} className={fieldClassName}>
    {({ value, onChange, name, disabled, ...control }) => (
      <PasswordInput
        autoComplete={autoComplete}
        name={name}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
      >
        <PasswordInputControl {...control} placeholder={placeholder} />
      </PasswordInput>
    )}
  </FormBase>
);
