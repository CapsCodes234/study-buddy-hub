import * as React from "react";
import { Eye, EyeOff } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type PasswordInputProps = Omit<React.ComponentProps<"input">, "type"> & {
  autoComplete: "current-password" | "new-password";
};

/**
 * A password field with a button that shows or hides what was typed.
 * It starts hidden and hides again on submit, so a password never stays readable
 * on an error screen and password managers still recognise the field.
 */
const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ className, id, disabled, ...props }, ref) => {
    const [visible, setVisible] = React.useState(false);
    const [announcement, setAnnouncement] = React.useState("");
    const input = React.useRef<HTMLInputElement>(null);
    const caret = React.useRef<[number, number] | null>(null);
    React.useImperativeHandle(ref, () => input.current!);

    React.useEffect(() => {
      const form = input.current?.form;
      const hide = () => setVisible(false);
      form?.addEventListener("submit", hide);
      return () => form?.removeEventListener("submit", hide);
    }, []);

    // Changing the type moves the caret to the start in some browsers.
    React.useLayoutEffect(() => {
      if (caret.current && document.activeElement === input.current) input.current.setSelectionRange(...caret.current);
      caret.current = null;
    }, [visible]);

    const toggle = () => {
      const { selectionStart, selectionEnd } = input.current;
      caret.current = [selectionStart ?? 0, selectionEnd ?? 0];
      setVisible(!visible);
      setAnnouncement(visible ? "Your password is hidden." : "Your password is visible.");
    };
    const Icon = visible ? EyeOff : Eye;

    return (
      <div className="relative">
        <Input
          ref={input}
          id={id}
          type={visible ? "text" : "password"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
          className={cn("h-11 pr-12", className)}
          {...props}
        />
        <button
          type="button"
          aria-label={visible ? "Hide password" : "Show password"}
          aria-controls={id}
          disabled={disabled}
          // Keep focus in the field, so an on-screen keyboard stays open.
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle}
          className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
        >
          <Icon aria-hidden className="size-[1.125rem]" />
        </button>
        <span className="sr-only" aria-live="polite">{announcement}</span>
      </div>
    );
  },
);
PasswordInput.displayName = "PasswordInput";

export { PasswordInput };
