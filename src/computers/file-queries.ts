/** One Computer's file reads share a prefix, so Refresh drops them together. */
export const fileKeys = {
  all: (computerId: string) => ["shed-files", computerId] as const,
  folder: (computerId: string, path: string, limit: number) =>
    [...fileKeys.all(computerId), "folder", path, limit] as const,
  file: (computerId: string, path: string, modifiedAt: number) =>
    [...fileKeys.all(computerId), "file", path, modifiedAt] as const,
};
