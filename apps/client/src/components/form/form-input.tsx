import { Input } from '@conduit/ui/components/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@conduit/ui/components/input-group';
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputIncrement,
} from '@conduit/ui/components/number-input';
import { IconChevronDown, IconChevronUp } from '@tabler/icons-react';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';

import { cn } from '@/lib/utils';

import type { FormControlFn } from './form-base';
import { FormBase } from './form-base';

export const FormInput: FormControlFn<
  Omit<ComponentPropsWithoutRef<typeof Input>, 'children'> & {
    children?: ReactNode;
    itemClassName?: string;
  }
> = ({
  children,
  control,
  name,
  label,
  description,
  labelAction,
  fieldClassName,
  itemClassName,
  descPosition,
  orientation,
  ...inputProps
}) => {
  return (
    <FormBase
      control={control}
      name={name}
      label={label}
      description={description}
      labelAction={labelAction}
      className={fieldClassName}
      orientation={orientation}
      descPosition={descPosition}
    >
      {(field) => (
        <div className={cn('flex', itemClassName)}>
          <Input {...field} {...inputProps} />
          {children}
        </div>
      )}
    </FormBase>
  );
};

export const FormInputGroup: FormControlFn<
  Omit<ComponentPropsWithoutRef<typeof Input>, 'children'> & {
    children?: ReactNode;
    leftAddon?: ReactNode;
    rightAddon?: ReactNode;
    itemClassName?: string;
  }
> = ({
  children,
  control,
  name,
  label,
  description,
  labelAction,
  fieldClassName,
  itemClassName,
  orientation,
  descPosition,
  leftAddon,
  rightAddon,
  ...inputProps
}) => {
  return (
    <FormBase
      control={control}
      name={name}
      label={label}
      description={description}
      labelAction={labelAction}
      className={fieldClassName}
      orientation={orientation}
      descPosition={descPosition}
    >
      {(field) => (
        <div className={cn('flex', itemClassName)}>
          <InputGroup className="min-h-10!">
            {leftAddon && <InputGroupAddon>{leftAddon}</InputGroupAddon>}
            <InputGroupInput {...field} {...inputProps} />
            {rightAddon && (
              <InputGroupAddon align="inline-end">{rightAddon}</InputGroupAddon>
            )}
          </InputGroup>
          {children}
        </div>
      )}
    </FormBase>
  );
};

export const FormNumberInput: FormControlFn<
  Omit<ComponentPropsWithoutRef<typeof NumberInputControl>, 'children'> & {
    step?: number;
    min?: number;
    max?: number;
    children?: ReactNode;
    itemClassName?: string;
  }
> = ({
  children,
  control,
  name,
  label,
  description,
  labelAction,
  fieldClassName,
  itemClassName,
  descPosition,
  orientation,
  step = 1,
  min,
  max,
  ...inputProps
}) => {
  return (
    <FormBase
      control={control}
      name={name}
      label={label}
      description={description}
      labelAction={labelAction}
      className={fieldClassName}
      orientation={orientation}
      descPosition={descPosition}
    >
      {({ name, value, disabled, onChange, ...field }) => (
        <div className={cn('flex', itemClassName)}>
          <NumberInput
            className="relative w-full"
            name={name}
            value={value}
            disabled={disabled}
            min={min}
            max={max}
            step={step}
            onValueChange={(next) => onChange(next ?? 0)}
          >
            <NumberInputControl
              {...field}
              {...inputProps}
              className={cn('pr-6', inputProps.className)}
            />
            <div className="absolute inset-y-0 right-0 flex w-6 flex-col">
              <NumberInputIncrement
                aria-label="Increase"
                className="grid flex-1 place-items-center disabled:opacity-50"
              >
                <IconChevronUp className="size-3" />
              </NumberInputIncrement>
              <NumberInputDecrement
                aria-label="Decrease"
                className="grid flex-1 place-items-center disabled:opacity-50"
              >
                <IconChevronDown className="size-3" />
              </NumberInputDecrement>
            </div>
          </NumberInput>
          {children}
        </div>
      )}
    </FormBase>
  );
};

export const FormFileInput: FormControlFn<{
  children: (props: {
    value: string;
    onChange: (url: string) => void;
  }) => ReactNode;
  itemClassName?: string;
}> = ({
  children,
  control,
  name,
  label,
  description,
  labelAction,
  fieldClassName,
  itemClassName,
  descPosition,
  orientation,
}) => {
  return (
    <FormBase
      control={control}
      name={name}
      label={label}
      description={description}
      labelAction={labelAction}
      className={fieldClassName}
      orientation={orientation}
      descPosition={descPosition}
    >
      {(field) => (
        <div className={cn('flex flex-col', itemClassName)}>
          {children({
            value: field.value as string,
            onChange: (url: string) => field.onChange(url),
          })}
        </div>
      )}
    </FormBase>
  );
};
