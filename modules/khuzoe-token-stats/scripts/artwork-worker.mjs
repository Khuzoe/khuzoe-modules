import {analyzeAlpha} from "./geometry.mjs";

self.onmessage = ({data: {id, alpha, width, height}}) => {
  try { self.postMessage({id, profile: analyzeAlpha(alpha, width, height)}); }
  catch { self.postMessage({id, profile: null}); }
};
