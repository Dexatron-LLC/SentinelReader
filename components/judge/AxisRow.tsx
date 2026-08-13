'use client';

/**
 * One rubric axis: the panel's final score, how it was arrived at, and the individual
 * judges' reasoning behind a disclosure.
 */

import { axisLabel } from '../../lib/domain/judge';
import type { AxisSummary, JudgeId } from '../../lib/domain/types';
import { ratingTone, toneFill, toneText } from '../../lib/ui/verdict';
import { ABSENT } from '../../lib/ui/format';
import { Badge, SectionLabel } from '../ui/primitives';
import { Justification } from './Justification';

export function AxisRow({
  axis,
  judges,
}: {
  axis: AxisSummary;
  judges: readonly JudgeId[];
}) {
  const tone = ratingTone(axis.final);

  return (
    <article className="border-b border-border-subtle px-4 py-4 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h3 className="text-sm font-semibold text-foreground">{axisLabel(axis.axis)}</h3>

        <div className="flex items-center gap-3">
          <PipMeter value={axis.final} />
          <span className={`font-mono text-sm tnum ${toneText(tone)}`}>
            {axis.final === null ? ABSENT : `${formatScore(axis.final)}/5`}
          </span>
        </div>
      </div>

      {axis.final === null ? (
        // `ratings.final` covers only the axes EVERY judge rated. An axis one judge
        // scored alone has no panel score, and substituting its mean would promote a
        // single opinion into a panel result.
        <p className="mt-1 text-xs text-faint">Not rated by all judges — no panel score.</p>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {axis.adjudicated !== null ? (
          /*
           * The adjudicated pair is rendered UNATTRIBUTED on purpose. Nothing in the
           * source file states that array position corresponds to judge order — the
           * correspondence is only ever inferred — so labelling these values with judge
           * names would be an invented claim about who revised what.
           *
           * A pair identical to the originals still counts as adjudicated: presence
           * means a second round RAN, not that the values changed. Do not hide it.
           */
          <Badge
            tone="info"
            glyph="⚖"
            title="A second scoring round ran for this axis. The values are shown unattributed: the source does not say which judge produced which."
          >
            adjudicated [{axis.adjudicated.map(formatScore).join(', ')}]
          </Badge>
        ) : null}

        {axis.finalDivergesFromMean ? (
          <Badge
            tone="caution"
            glyph="!"
            title="The panel's final score is not the average of what the judges individually gave."
          >
            adjudication moved this away from the raw mean
            {axis.meanOfPerJudge === null ? '' : ` (mean ${formatScore(axis.meanOfPerJudge)})`}
          </Badge>
        ) : null}

        {axis.disagreement ? (
          <Badge tone="caution" glyph="↔" title="The judges did not agree on this axis.">
            judges disagree
            {axis.spread === null ? '' : ` (spread ${formatScore(axis.spread)})`}
          </Badge>
        ) : null}
      </div>

      <details className="group mt-3">
        <summary className="cursor-pointer list-none text-xs font-medium text-muted hover:text-foreground">
          <span className="inline-block w-3 group-open:rotate-90" aria-hidden="true">
            ›
          </span>
          Per-judge reasoning
        </summary>

        <div className="mt-3 flex flex-col gap-4 border-l border-border-subtle pl-4">
          {judges.map((id) => {
            // `undefined` (judge absent from the map) and `null` (present, did not rate)
            // both mean "no rating" — and neither may render as a zero or a blank.
            const rating = axis.perJudge.get(id) ?? null;

            return (
              <div key={id} className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <SectionLabel>{id}</SectionLabel>
                  {rating === null ? (
                    <Badge tone="neutral" glyph="–" title="This judge did not score this axis.">
                      not rated
                    </Badge>
                  ) : (
                    <>
                      <Badge tone={ratingTone(rating.rating)}>
                        {formatScore(rating.rating)}/5
                      </Badge>
                      {rating.severity !== null ? (
                        <Badge tone="caution">severity: {rating.severity}</Badge>
                      ) : null}
                    </>
                  )}
                </div>

                {rating === null ? (
                  <p className="text-xs text-faint">No reasoning recorded for this axis.</p>
                ) : (
                  <Justification text={rating.justification} citations={rating.citations} />
                )}
              </div>
            );
          })}
        </div>
      </details>
    </article>
  );
}

/**
 * Five pips, each partially fillable, so a fractional final (4.5 after adjudication)
 * reads honestly instead of being rounded into a whole pip it did not earn.
 */
function PipMeter({ value }: { value: number | null }) {
  const tone = ratingTone(value);
  const label = value === null ? 'not rated by all judges' : `${formatScore(value)} out of 5`;

  return (
    <span className="inline-flex items-center gap-1" role="img" aria-label={label} title={label}>
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = value === null ? 0 : Math.min(Math.max(value - i, 0), 1);
        return (
          <span
            key={i}
            className="h-1.5 w-5 overflow-hidden rounded-sm bg-surface-sunken"
            aria-hidden="true"
          >
            <span
              className={`block h-full ${toneFill(tone)}`}
              style={{ width: `${fill * 100}%` }}
            />
          </span>
        );
      })}
    </span>
  );
}

/** `5` → `"5"`, `4.5` → `"4.5"`. Whole scores keep no decimal noise. */
function formatScore(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}
