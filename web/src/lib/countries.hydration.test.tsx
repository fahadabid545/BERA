import { cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";

import { COUNTRY_CODES, countryOptions, useCountryOptions } from "./countries";

function Probe() {
  return (
    <ul>
      {useCountryOptions().map((option) => (
        <li key={option.value}>{option.label}</li>
      ))}
    </ul>
  );
}

afterEach(cleanup);

describe("the country list across server and browser", () => {
  it("is the plain codes on the server, so it cannot differ from the browser's first render", () => {
    const html = renderToString(<Probe />);
    expect(html).toContain("<li>GB</li>");
    expect(html).not.toContain("United Kingdom");
    expect(html).toContain("<li>Other</li>");
  });

  it("lists every country code and Other, on the server too", () => {
    expect(renderToString(<Probe />).match(/<li>/g)).toHaveLength(COUNTRY_CODES.length + 1);
  });

  it("shows the real names once the page is in the browser", () => {
    render(<Probe />);
    expect(screen.getByText("United Kingdom")).toBeTruthy();
    expect(screen.queryByText("GB")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(countryOptions().length);
  });
});
