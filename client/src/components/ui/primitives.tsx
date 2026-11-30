// Small shadcn-style primitives: Input, DropdownMenu, Dialog, Skeleton, Select.
import { forwardRef, useRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Check, ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn('h-9 w-full rounded-lg border bg-transparent px-3 text-sm outline-none transition placeholder:text-muted-foreground focus:border-primary/60 focus:ring-2 focus:ring-primary/20', className)}
    {...props}
  />
));
Input.displayName = 'Input';

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select
        className={cn('h-9 appearance-none rounded-lg border bg-card pl-3 pr-8 text-sm outline-none transition focus:border-primary/60 focus:ring-2 focus:ring-primary/20', className)}
        {...props}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  );
}

export const Skeleton = ({ className }: { className?: string }) => (
  <div className={cn('relative overflow-hidden rounded-md bg-muted', className)}>
    <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-foreground/5 to-transparent" />
  </div>
);

// ── Dropdown menu ────────────────────────────────────────────────────────────
export const DropdownMenu = Dropdown.Root;
export const DropdownMenuTrigger = Dropdown.Trigger;

export function DropdownMenuContent({ className, children, onKeyDown, onCloseAutoFocus, ...props }: Dropdown.DropdownMenuContentProps) {
  // Closing a menu normally puts focus back on the button that opened it, which leaves a focus ring
  // on it after a mouse click elsewhere. Only do that when the menu was used with the keyboard.
  const usedKeyboard = useRef(false);
  return (
    <Dropdown.Portal>
      <Dropdown.Content
        sideOffset={6}
        className={cn('z-50 min-w-[11rem] overflow-hidden rounded-xl border bg-card p-1 text-sm shadow-xl shadow-black/20 data-[state=open]:animate-in', className)}
        onKeyDown={(e) => {
          usedKeyboard.current = true;
          onKeyDown?.(e);
        }}
        onCloseAutoFocus={(e) => {
          onCloseAutoFocus?.(e);
          if (!usedKeyboard.current) e.preventDefault();
          usedKeyboard.current = false;
        }}
        {...props}
      >
        {children}
      </Dropdown.Content>
    </Dropdown.Portal>
  );
}

export function DropdownMenuItem({ className, ...props }: Dropdown.DropdownMenuItemProps) {
  return (
    <Dropdown.Item
      className={cn('flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-2 outline-none transition data-[highlighted]:bg-accent [&_svg]:size-4', className)}
      {...props}
    />
  );
}

export function DropdownMenuCheckItem({ checked, children, onSelect }: { checked: boolean; children: ReactNode; onSelect: () => void }) {
  return (
    <DropdownMenuItem onSelect={onSelect}>
      <span className="flex size-4 items-center justify-center">{checked && <Check className="text-primary" />}</span>
      {children}
    </DropdownMenuItem>
  );
}

export const DropdownMenuLabel = ({ children }: { children: ReactNode }) => <Dropdown.Label className="px-2.5 pb-1 pt-1.5 text-xs font-medium text-muted-foreground">{children}</Dropdown.Label>;
export const DropdownMenuSeparator = () => <Dropdown.Separator className="my-1 h-px bg-border" />;

// ── Dialog ───────────────────────────────────────────────────────────────────
export function Dialog({ open, onOpenChange, title, description, children, className }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode; className?: string;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
        <DialogPrimitive.Content
          className={cn('fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border bg-card p-6 shadow-2xl outline-none', className)}
        >
          <DialogPrimitive.Title className="text-lg font-semibold">{title}</DialogPrimitive.Title>
          {description ? <DialogPrimitive.Description className="mt-1 text-sm text-muted-foreground">{description}</DialogPrimitive.Description> : <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>}
          <div className="mt-5">{children}</div>
          <DialogPrimitive.Close className="absolute right-4 top-4 rounded-md p-1 text-muted-foreground transition hover:bg-accent hover:text-foreground">
            <X className="size-4" />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
