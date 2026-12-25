// Builds hash /assets names and version /vision folders. Everything else must be
// revalidated, above all the page that points to them.
export const cacheControl = (path: string) =>
  /^\/(assets|vision)\//.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache'
