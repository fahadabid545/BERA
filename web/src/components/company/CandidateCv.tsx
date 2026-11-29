"use client";

import { useEffect, useState } from "react";

import { Card, ResultGlyph, SegmentedControl, type Result } from "@/components/ui";
import { getJson, type ApiError } from "@/lib/api";

type Highlights = {
  segments: { text: string; requirement_id: string | null }[];
  requirements: { id: string; text: string; verdict: Result }[];
  unmatched: number;
};

const VERDICT_WORDS: Record<string, string> = {
  met: "Met",
  partly_met: "Partly met",
};

function HighlightedText({ base }: { base: string }) {
  const [shown, setShown] = useState<Highlights | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    let stopped = false;
    void getJson<Highlights>(`${base}cv-text/`).then((result) => {
      if (stopped) return;
      if (result.ok) setShown(result.data);
      else setError(result.error);
    });
    return () => {
      stopped = true;
    };
  }, [base]);

  if (error) {
    return (
      <p className="ui-error" role="alert">
        {error.message}
      </p>
    );
  }
  if (!shown) return null;
  const number = (id: string) => shown.requirements.findIndex((item) => item.id === id) + 1;
  return (
    <>
      <div className="cv-text" aria-label="CV text">
        {shown.segments.map((piece, index) =>
          piece.requirement_id ? (
            <mark key={index} className="cv-text__mark">
              {piece.text}
              <sup>{number(piece.requirement_id)}</sup>
            </mark>
          ) : (
            <span key={index}>{piece.text}</span>
          ),
        )}
      </div>
      {shown.requirements.length > 0 && (
        <ol className="cv-text__legend" aria-label="Highlighted requirements">
          {shown.requirements.map((item) => (
            <li key={item.id}>
              {item.text} <ResultGlyph result={item.verdict} /> {VERDICT_WORDS[item.verdict]}
            </li>
          ))}
        </ol>
      )}
      {shown.unmatched > 0 && (
        <p role="status">
          {shown.unmatched} {shown.unmatched === 1 ? "quote" : "quotes"} not found in the text.
        </p>
      )}
    </>
  );
}

/** The candidate's CV: the original file, or its text with the evidence behind each requirement
 * highlighted. */
export function CandidateCv({ base, canPreview }: { base: string; canPreview: boolean }) {
  const [view, setView] = useState("original");
  return (
    <Card aria-label="CV">
      <div className="page-actions">
        <SegmentedControl
          label="CV view"
          value={view}
          options={[
            { value: "original", label: "Original" },
            { value: "highlights", label: "Highlights" },
          ]}
          onChange={setView}
        />
        <a className="ui-button ui-button--secondary" href={`${base}cv/?download=1`}>
          Download CV
        </a>
      </div>
      {view === "original" && canPreview && (
        <iframe className="cv-preview" title="CV preview" src={`${base}cv/`} />
      )}
      {view === "highlights" && <HighlightedText base={base} />}
    </Card>
  );
}
