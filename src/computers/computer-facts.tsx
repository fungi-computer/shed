import { cn } from "@fungi.computer/caps/lib/cn";

/**
 * The one muted mono facts line ("Default · 4 vCPU · 8 GiB · $0.03/h"). The
 * caller passes only facts its host reports; absent ones drop out, so the
 * line never shows a placeholder.
 */
export function ComputerFacts({
  facts,
  className,
}: {
  facts: readonly (string | null | undefined | false)[];
  className?: string;
}) {
  const shown = facts.filter(
    (fact): fact is string => typeof fact === "string" && fact !== "",
  );
  if (shown.length === 0) return null;
  return (
    <p
      className={cn(
        "m-0 truncate font-mono text-xs text-(--stipe-fg-muted)",
        className,
      )}
      data-computer-facts
    >
      {shown.join(" · ")}
    </p>
  );
}
