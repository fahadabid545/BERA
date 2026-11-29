"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { whoIsSignedIn } from "@/lib/api";

import { WHERE_NEXT } from "../content";
import { ProjectScene, ScoreScene, UploadScene, UsageScene } from "../Scenes";
import { MarkedHeading, SceneTile, type Tint } from "../SceneTiles";

const SCENES = [UploadScene, ProjectScene, UsageScene, ScoreScene];
const TINTS: Tint[] = ["lime", "lilac", "sky", "pink"];

/** For a visitor who is already signed in: four ways straight back into the product. Anyone else
 * sees nothing, and nothing is asked of the server beyond who is signed in. */
export function WhereNext() {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    void whoIsSignedIn().then(setName);
  }, []);
  if (name === null) return null;
  return (
    <section className="where-next" aria-labelledby="where-next">
      <span className="home-eyebrow">
        {WHERE_NEXT.welcome}, {name}
      </span>
      <MarkedHeading id="where-next" heading={WHERE_NEXT.heading} />
      <ul className="where-next__cards">
        {WHERE_NEXT.options.map((option, index) => (
          <li key={option.href}>
            <Link href={option.href} className="where-next__link">
              <SceneTile title={option.title} tint={TINTS[index]} Scene={SCENES[index]} />
              <span className="where-next__open">{WHERE_NEXT.open}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
