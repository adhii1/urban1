import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cn } from '@/lib/utils';

type ActionProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  asChild?: boolean;
  tone?: 'primary' | 'secondary' | 'quiet' | 'danger';
};

export const CustomerAction = React.forwardRef<HTMLButtonElement, ActionProps>(function CustomerAction(
  { asChild = false, tone = 'primary', className, type, ...props }, ref,
) {
  const Component = asChild ? Slot : 'button';
  return <Component ref={ref} type={asChild ? undefined : type ?? 'button'} className={cn('uc-action', `uc-action--${tone}`, className)} {...props} />;
});

type SurfaceProps = React.HTMLAttributes<HTMLDivElement> & { asChild?: boolean };

export const CustomerSurface = React.forwardRef<HTMLDivElement, SurfaceProps>(function CustomerSurface(
  { asChild = false, className, ...props }, ref,
) {
  const Component = asChild ? Slot : 'div';
  return <Component ref={ref} className={cn('uc-surface', className)} {...props} />;
});

type ChoiceProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  selected: boolean;
  icon: React.ReactNode;
  title: string;
  description?: string;
  detail?: string;
};

export const CustomerChoice = React.forwardRef<HTMLButtonElement, ChoiceProps>(function CustomerChoice(
  { selected, icon, title, description, detail, className, ...props }, ref,
) {
  return <button
    ref={ref}
    type="button"
    aria-pressed={selected}
    className={cn('uc-choice', selected && 'uc-choice--selected', className)}
    {...props}
  >
    <span className="uc-choice__icon" aria-hidden="true">{icon}</span>
    <span className="uc-choice__body"><strong>{title}</strong>{description && <small>{description}</small>}</span>
    {detail && <span className="uc-choice__detail">{detail}</span>}
  </button>;
});
