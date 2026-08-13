'use client';

/**
 * The harness's own pre-rendered judge report, shown verbatim.
 *
 * This is a FALLBACK view, never the primary one. The harness hard-wraps this text at
 * 80 columns destructively — it breaks words and citations mid-token
 * (`getPublish\n        Draft`, `[environment/rep\n        o/modules/...]`) — so the
 * structured `ratings` are the readable source and this is kept only because it is the
 * exact bytes the reviewer saw.
 *
 * Consequently: never reflow, re-wrap, trim, or normalize the whitespace here. The
 * 80-column alignment and the box-drawing rules ARE the content. It scrolls
 * horizontally inside its own container so it can never widen the page.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { PreformattedText, Button } from '../ui/primitives';

export function FormattedReport({ text }: { text: string }) {
  return (
    // `min-w-0` is what keeps the pre's horizontal scroll contained: without it a flex
    // or grid parent sizes to the widest line and the whole page scrolls sideways.
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex justify-end">
        <CopyButton text={text} label="Copy report" />
      </div>
      <PreformattedText text={text} maxHeight="40rem" className="min-w-0" />
    </div>
  );
}

/**
 * Copy-to-clipboard affordance shared by the judge views.
 *
 * Lives here rather than in the shared primitives because it is only needed by this
 * feature; lift it if a third caller appears.
 */
export function CopyButton({
  text,
  label = 'Copy',
  title,
}: {
  text: string;
  label?: string;
  title?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const onClick = useCallback(() => {
    // A rejected promise (insecure context, denied permission, no Clipboard API) must
    // not surface as an unhandled rejection — the button simply does not confirm.
    void (async () => {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1500);
      } catch {
        setCopied(false);
      }
    })();
  }, [text]);

  return (
    <Button onClick={onClick} title={title ?? 'Copy to clipboard'}>
      {copied ? '✓ Copied' : label}
    </Button>
  );
}
