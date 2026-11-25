// Both entry pages use hash navigation. Only the two published mount paths
// can become the base of an API, media, or artwork URL.
export const appBase = window.location.pathname.startsWith("/ibookkeeping/")
  ? "/ibookkeeping/"
  : "/";
