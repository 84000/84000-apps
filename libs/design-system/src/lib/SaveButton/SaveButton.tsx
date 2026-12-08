'use client';

import { Loader2Icon } from 'lucide-react';
import { Button, ButtonProps } from '../Button/Button';
import { useState } from 'react';
import { cn } from '@eightyfourthousand/lib-utils';

export const SaveButton = ({
  onClick,
  className,
  disabled = false,
  saving = false,
  label = 'Save',
  ...props
}: ButtonProps & {
  onClick: () => Promise<void>;
  disabled?: boolean;
  /** A save is running that this button may not have started. */
  saving?: boolean;
  className?: string;
  label?: string;
}) => {
  const [isSaving, setIsSaving] = useState(false);
  const busy = saving || isSaving;
  return (
    <Button
      className={cn('min-w-18', className)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      aria-label={busy ? 'Saving' : undefined}
      onClick={async () => {
        setIsSaving(true);
        try {
          await onClick();
        } catch (error) {
          // TODO: handle error properly, e.g., show a toast notification
          console.error('Failed to save:', error);
        } finally {
          setIsSaving(false);
        }
      }}
      {...props}
    >
      {busy ? <Loader2Icon className="animate-spin" /> : label}
    </Button>
  );
};
