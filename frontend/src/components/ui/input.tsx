import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => (
    <input
      type={type}
      className={cn(
        "flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0]/35 focus-visible:border-[#2878D0] disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      ref={ref}
      {...props}
    />
  )
);
Input.displayName = "Input";

const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      className={cn(
        "flex min-h-[80px] w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0]/35 focus-visible:border-[#2878D0] disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      ref={ref}
      {...props}
    />
  )
);
Textarea.displayName = "Textarea";

const Label = React.forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(
  ({ className, ...props }, ref) => (
    <label
      ref={ref}
      className={cn(
        "text-xs font-medium leading-none text-foreground/90 peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
        className
      )}
      {...props}
    />
  )
);
Label.displayName = "Label";

interface ParsedOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
}

function nodeToText(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeToText).join("");
  if (React.isValidElement(node)) {
    return nodeToText((node.props as { children?: React.ReactNode }).children);
  }
  return "";
}

function extractOptions(children: React.ReactNode, group?: string): ParsedOption[] {
  const result: ParsedOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === React.Fragment) {
      result.push(
        ...extractOptions((child.props as { children?: React.ReactNode }).children, group)
      );
      return;
    }
    if (child.type === "optgroup") {
      const props = child.props as React.OptgroupHTMLAttributes<HTMLOptGroupElement>;
      result.push(...extractOptions(props.children, props.label));
      return;
    }
    if (child.type === "option") {
      const props = child.props as React.OptionHTMLAttributes<HTMLOptionElement>;
      const label = nodeToText(props.children).trim();
      const val = props.value !== undefined ? String(props.value) : label;
      result.push({
        value: val,
        label,
        disabled: Boolean(props.disabled),
        group,
      });
    }
  });
  return result;
}

function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

type SelectNativeProps = React.SelectHTMLAttributes<HTMLSelectElement> & {
  /** Show long selected values without clipping and give the option list extra room. */
  fullLabel?: boolean;
};

const SelectNative = React.forwardRef<HTMLSelectElement, SelectNativeProps>(
  (
    {
      className,
      children,
      value,
      defaultValue,
      onChange,
      onBlur,
      disabled,
      required,
      name,
      id,
      title,
      fullLabel = false,
      ...rest
    },
    forwardedRef
  ) => {
    const innerSelectRef = React.useRef<HTMLSelectElement | null>(null);
    const searchInputRef = React.useRef<HTMLInputElement | null>(null);
    const listRef = React.useRef<HTMLDivElement | null>(null);

    const [open, setOpen] = React.useState(false);
    const [search, setSearch] = React.useState("");
    const [highlightedIdx, setHighlightedIdx] = React.useState(-1);

    const isControlled = value !== undefined;
    const options = React.useMemo(() => extractOptions(children), [children]);

    const [uncontrolledValue, setUncontrolledValue] = React.useState<string>(() => {
      if (defaultValue !== undefined) return String(defaultValue);
      return options[0]?.value ?? "";
    });

    const currentValue = isControlled ? String(value ?? "") : uncontrolledValue;

    // Keep uncontrolled state synced if underlying DOM <select> was mutated (e.g. react-hook-form reset/setValue)
    React.useEffect(() => {
      if (!isControlled && innerSelectRef.current) {
        const domVal = innerSelectRef.current.value;
        if (domVal !== uncontrolledValue) {
          setUncontrolledValue(domVal);
        }
      }
    });

    const setMergedRef = React.useCallback(
      (node: HTMLSelectElement | null) => {
        innerSelectRef.current = node;
        if (typeof forwardedRef === "function") {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      },
      [forwardedRef]
    );

    const selectedOption = React.useMemo(
      () => options.find((o) => o.value === currentValue) || options[0],
      [options, currentValue]
    );

    const showSearch = options.length > 7;

    const filteredOptions = React.useMemo(() => {
      const q = normalizeText(search.trim());
      if (!q) return options;
      return options.filter(
        (o) =>
          normalizeText(o.label).includes(q) ||
          (o.group && normalizeText(o.group).includes(q))
      );
    }, [options, search]);

    React.useEffect(() => {
      if (open) {
        setSearch("");
        const selIdx = options.findIndex((o) => o.value === currentValue);
        setHighlightedIdx(selIdx >= 0 ? selIdx : 0);
      }
    }, [open, currentValue, options]);

    React.useEffect(() => {
      if (!open) return;
      if (highlightedIdx >= filteredOptions.length) {
        setHighlightedIdx(filteredOptions.length > 0 ? 0 : -1);
      }
    }, [filteredOptions.length, highlightedIdx, open]);

    const commitSelection = React.useCallback(
      (nextVal: string) => {
        const selectEl = innerSelectRef.current;
        if (selectEl) {
          const nativeSetter = Object.getOwnPropertyDescriptor(
            window.HTMLSelectElement.prototype,
            "value"
          )?.set;
          if (nativeSetter) {
            nativeSetter.call(selectEl, nextVal);
          } else {
            selectEl.value = nextVal;
          }

          if (onChange) {
            const syntheticEvent = {
              target: selectEl,
              currentTarget: selectEl,
              type: "change",
              bubbles: true,
              preventDefault: () => {},
              stopPropagation: () => {},
            } as unknown as React.ChangeEvent<HTMLSelectElement>;
            onChange(syntheticEvent);
          }

          if (!isControlled) {
            // Re-read after onChange in case handler reset e.target.value = "" (e.g. bulk action menus)
            setUncontrolledValue(selectEl.value);
          }
        } else if (!isControlled) {
          setUncontrolledValue(nextVal);
        }

        setOpen(false);
      },
      [isControlled, onChange]
    );

    const handleKeyDown = (e: React.KeyboardEvent) => {
      if (disabled) return;
      if (!open) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setOpen(true);
        }
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightedIdx((prev) => {
          for (let step = 1; step <= filteredOptions.length; step++) {
            const next = (prev + step) % filteredOptions.length;
            if (!filteredOptions[next]?.disabled) return next;
          }
          return prev;
        });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightedIdx((prev) => {
          for (let step = 1; step <= filteredOptions.length; step++) {
            const next = (prev - step + filteredOptions.length) % filteredOptions.length;
            if (!filteredOptions[next]?.disabled) return next;
          }
          return prev;
        });
      } else if (e.key === "Enter") {
        const opt = filteredOptions[highlightedIdx];
        if (opt && !opt.disabled) {
          e.preventDefault();
          commitSelection(opt.value);
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };

    const isPlaceholderLike =
      !selectedOption || selectedOption.value === "";

    return (
      <div className={cn("relative w-full", className?.includes("w-auto") && "w-auto")}>
        {/* Hidden native <select> preserves form submission, HTML5 required validation, and react-hook-form refs */}
        <select
          ref={setMergedRef}
          name={name}
          id={id ? `${id}-native` : undefined}
          required={required}
          disabled={disabled}
          tabIndex={-1}
          aria-hidden="true"
          value={isControlled ? value : undefined}
          defaultValue={!isControlled ? defaultValue : undefined}
          onChange={onChange || (() => {})}
          onBlur={onBlur}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-0 w-full opacity-0"
          {...rest}
        >
          {children}
        </select>

        <PopoverPrimitive.Root
          open={open}
          onOpenChange={(next) => {
            if (disabled) return;
            setOpen(next);
            if (!next && onBlur && innerSelectRef.current) {
              onBlur({
                target: innerSelectRef.current,
                currentTarget: innerSelectRef.current,
              } as React.FocusEvent<HTMLSelectElement>);
            }
          }}
        >
          <PopoverPrimitive.Trigger asChild>
            <button
              type="button"
              id={id}
              disabled={disabled}
              onKeyDown={handleKeyDown}
              title={title || selectedOption?.label}
              aria-expanded={open}
              aria-haspopup="listbox"
              className={cn(
                "group flex w-full items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 text-left text-sm shadow-[0_1px_2px_rgba(16,28,44,0.04)] ring-offset-background transition-all",
                fullLabel ? "h-auto min-h-10 py-2" : "h-10 py-1.5",
                "hover:border-[#2878D0]/55 hover:bg-muted/20",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0]/35 focus-visible:border-[#2878D0]",
                "data-[state=open]:border-[#2878D0] data-[state=open]:ring-2 data-[state=open]:ring-[#2878D0]/20",
                "disabled:cursor-not-allowed disabled:opacity-50",
                className
              )}
            >
              <span
                className={cn(
                  fullLabel
                    ? "min-w-0 flex-1 whitespace-normal break-words leading-snug"
                    : "truncate leading-snug",
                  isPlaceholderLike ? "text-muted-foreground" : "text-foreground font-medium"
                )}
              >
                {selectedOption?.label || "Selectați..."}
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180 group-data-[state=open]:text-[#2878D0]" />
            </button>
          </PopoverPrimitive.Trigger>

          <PopoverPrimitive.Portal>
            <PopoverPrimitive.Content
              align="start"
              sideOffset={6}
              collisionPadding={12}
              onOpenAutoFocus={(e) => {
                e.preventDefault();
                if (showSearch && window.matchMedia("(pointer: fine)").matches) {
                  searchInputRef.current?.focus();
                }
              }}
              onKeyDown={handleKeyDown}
              className={cn(
                "z-[70] pointer-events-auto min-w-[220px] max-w-[min(460px,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-border/90 bg-popover text-popover-foreground shadow-xl",
                fullLabel
                  ? "w-[min(460px,calc(100vw-1.5rem))]"
                  : "w-[var(--radix-popover-trigger-width)]",
                "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95"
              )}
            >
              {showSearch && (
                <div className="border-b bg-muted/25 p-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setHighlightedIdx(0);
                      }}
                      placeholder="Caută opțiune..."
                      className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-7 text-xs outline-none transition-colors focus:border-[#2878D0] focus:ring-2 focus:ring-[#2878D0]/20"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                        aria-label="Șterge căutarea"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div
                ref={listRef}
                role="listbox"
                onWheel={(e) => e.stopPropagation()}
                onTouchMove={(e) => e.stopPropagation()}
                className="max-h-[270px] overflow-y-auto overscroll-contain p-1.5 space-y-0.5"
              >
                {filteredOptions.length === 0 ? (
                  <div className="px-3 py-5 text-center text-xs text-muted-foreground">
                    Nicio opțiune găsită.
                  </div>
                ) : (
                  filteredOptions.map((opt, idx) => {
                    const isSelected = opt.value === currentValue;
                    const isHighlighted = idx === highlightedIdx;
                    const prevGroup = idx > 0 ? filteredOptions[idx - 1].group : undefined;
                    const showGroupHeader = opt.group && opt.group !== prevGroup;

                    return (
                      <React.Fragment key={`${opt.value}-${idx}`}>
                        {showGroupHeader && (
                          <div className="px-2.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            {opt.group}
                          </div>
                        )}
                        <button
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          disabled={opt.disabled}
                          onMouseEnter={() => setHighlightedIdx(idx)}
                          onClick={() => !opt.disabled && commitSelection(opt.value)}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs sm:text-[13px] transition-colors",
                            isSelected
                              ? "bg-[#2878D0]/12 text-[#101C2C] dark:text-white font-semibold"
                              : isHighlighted
                              ? "bg-muted/80 text-foreground"
                              : "text-foreground/90 hover:bg-muted/60",
                            opt.disabled && "opacity-45 cursor-not-allowed"
                          )}
                        >
                          <span className="min-w-0 flex-1 leading-snug break-words">
                            {opt.label}
                          </span>
                          {isSelected && (
                            <Check className="h-4 w-4 shrink-0 text-[#2878D0]" />
                          )}
                        </button>
                      </React.Fragment>
                    );
                  })
                )}
              </div>
            </PopoverPrimitive.Content>
          </PopoverPrimitive.Portal>
        </PopoverPrimitive.Root>
      </div>
    );
  }
);
SelectNative.displayName = "SelectNative";

export { Input, Textarea, Label, SelectNative };
