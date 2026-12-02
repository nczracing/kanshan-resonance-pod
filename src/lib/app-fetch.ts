type AppFetch = (input: string, init?: RequestInit) => Promise<Response>;

let demoFetch: AppFetch | undefined;
let bundledGifs: ReadonlySet<string> | undefined;
let inlineAssets: Readonly<Record<string, string>> = {};

export function installMobileDemo(fetcher: AppFetch, gifs: string[], assets: Record<string, string>) {
  demoFetch = fetcher;
  bundledGifs = new Set(gifs);
  inlineAssets = assets;
}

export function isStandalone() {
  return Boolean(demoFetch);
}

export function hasGif(fileName: string) {
  return bundledGifs?.has(fileName) ?? true;
}

export function getAssetUrl(path: string) {
  return isStandalone() ? (inlineAssets[path] ?? `.${path}`) : path;
}

export function appFetch(input: string, init?: RequestInit) {
  return demoFetch ? demoFetch(input, init) : fetch(input, init);
}
