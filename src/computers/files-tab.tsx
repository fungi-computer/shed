import { Skeleton } from "@fungi.computer/caps/components/skeleton";
import { fileKeys } from "./file-queries.js";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { Sigil } from "@fungi.computer/sigils";
import { highlightToHtml } from "@fungi.computer/caps/lib/tanstack-highlight";
import type { AppRoot } from "@fungi.computer/agar";
import {
  listComputerFiles,
  readComputerFile,
  type ComputerListing,
} from "@fungi.computer/agar/computer";
import {
  computerUnsavedCountSentence,
  type ComputerUnsavedFiles,
} from "@fungi.computer/agar/computer-contracts";
import { Status } from "@fungi.computer/caps/components/status";
import { maximumListEntries } from "@fungi.computer/computer-contract/limits";
import { LoadingState } from "@fungi.computer/caps/blocks/loading-state";
import { Button } from "@fungi.computer/caps/components/button";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { toast } from "@fungi.computer/caps/components/toaster";
import { cn } from "@fungi.computer/caps/lib/cn";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  File,
  Folder,
  RefreshCw,
  Terminal,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { failureReason, reportCatchFailure } from "../failure.js";
import { useReportFailureOnce } from "../use-failure-once.js";
import { formatDuration } from "./computer-model.js";
import { PreviewNote } from "./preview-pane.js";

/** Where a Computer's own files start. */
const workspaceRoot = "/workspace";
/** The host reads at most this much of one file. */
const READ_LIMIT_BYTES = 128 * 1024;

type Entry = ComputerListing["entries"][number];

function join(directory: string, name: string) {
  return directory.endsWith("/")
    ? `${directory}${name}`
    : `${directory}/${name}`;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * The Computer's files, read-only: a tree that loads each folder when it
 * opens, and the chosen file with line numbers in one dark well.
 */
export function FilesTab({
  app,
  computerId,
  onOpenInTerminal,
  active = true,
  unsaved,
}: {
  active?: boolean;
  /** What the running Computer reports it cannot save. */
  unsaved?: ComputerUnsavedFiles | undefined;
  onOpenInTerminal?: (directory: string) => void;
  app: Pick<AppRoot, "capabilities">;
  computerId: string;
}) {
  const client = useQueryClient();
  const root = useFolder(app, computerId, workspaceRoot, active);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: fileKeys.all(computerId) });
  };
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set([workspaceRoot]),
  );
  const [selected, setSelected] = useState<Readonly<{
    path: string;
    entry: Entry;
  }> | null>(null);
  const toggle = (path: string) => {
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };
  if (root.entries?.length === 0)
    return (
      <div className="h-full overflow-auto">
        <EmptyState
          variant="list"
          visual={<Sigil name="computer" size={20} />}
          title="No files yet"
          description="Files saved in /workspace will appear here."
          actionList={[
            ...(onOpenInTerminal
              ? [
                  {
                    label: "Open terminal",
                    icon: <Terminal />,
                    onSelect: () => {
                      onOpenInTerminal(workspaceRoot);
                    },
                  },
                ]
              : []),
            { label: "Refresh files", icon: <RefreshCw />, onSelect: refresh },
          ]}
        />
      </div>
    );
  return (
    <div className="@container h-full min-h-0 px-xl pb-lg">
      <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-xl @3xl:grid-rows-1 @3xl:grid-cols-[280px_minmax(0,1fr)]">
        <div className="flex max-h-64 min-h-0 flex-col overflow-auto @3xl:max-h-none">
          <div className="flex h-8 shrink-0 items-center gap-sm px-xs">
            {unsaved ? (
              // In the path's own row, so the tree never moves.
              <span role="status" className="min-w-0 flex-1">
                <Status
                  size="compact"
                  tone="warning"
                  className="flex min-w-0"
                  label={
                    <span className="line-clamp-2 min-w-0 text-xs leading-4 whitespace-normal">
                      {computerUnsavedCountSentence(unsaved, "line")}
                    </span>
                  }
                />
              </span>
            ) : (
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-(--stipe-fg-muted)">
                {workspaceRoot}
              </span>
            )}
            <IconButton
              aria-label="Refresh files"
              title="Refresh files"
              icon={<RefreshCw />}
              onClick={refresh}
            />
          </div>
          <FolderRows
            active={active}
            folder={root}
            app={app}
            computerId={computerId}
            path={workspaceRoot}
            depth={0}
            open={open}
            selected={selected?.path ?? null}
            unsaved={unsaved?.paths}
            onToggle={toggle}
            onSelect={(path, entry) => {
              setSelected({ path, entry });
            }}
          />
        </div>
        {selected ? (
          <FileView
            key={selected.path}
            active={active}
            app={app}
            computerId={computerId}
            path={selected.path}
            chosen={selected.entry}
            onOpenInTerminal={onOpenInTerminal}
          />
        ) : (
          <div className="hidden place-items-center @3xl:grid">
            <PreviewNote title="Choose a file">
              Files open here to read. Edit them in the terminal or an App.
            </PreviewNote>
          </div>
        )}
      </div>
    </div>
  );
}

/** What a tree row says about the files that can't be saved, if anything. */
function unsavedMark(
  unsaved: readonly string[] | undefined,
  path: string,
  directory: boolean,
): string | null {
  const own = directory ? `${path}/` : path;
  if (unsaved?.includes(own)) return "Can't be saved right now";
  return directory && unsaved?.some((left) => left.startsWith(own))
    ? "Holds a file that can't be saved right now"
    : null;
}

type FolderProps = {
  active: boolean;
  app: Pick<AppRoot, "capabilities">;
  computerId: string;
  path: string;
  depth: number;
  open: ReadonlySet<string>;
  selected: string | null;
  /** The first files that can't be saved, by path; a folder ends in "/". */
  unsaved: readonly string[] | undefined;
  onToggle: (path: string) => void;
  onSelect: (path: string, entry: Entry) => void;
};

/** One folder's loaded entries; every reader of a folder shares its read. */
function useFolderEntries(
  app: FolderProps["app"],
  computerId: string,
  path: string,
  active: boolean,
) {
  const queryKey = fileKeys.folder(computerId, path);
  const listing = useInfiniteQuery({
    queryKey,
    refetchInterval: active ? 2_000 : false,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      listComputerFiles(app.capabilities, {
        path,
        limit: maximumListEntries,
        offset: pageParam,
      }),
    getNextPageParam: (page) => page.nextOffset,
  });
  const { data } = listing;
  // A file made between two page reads shifts an entry into both.
  const entries = useMemo(
    () =>
      data === undefined
        ? undefined
        : [
            ...new Map(
              data.pages.flatMap((page) =>
                page.entries.map((entry) => [entry.name, entry] as const),
              ),
            ).values(),
          ],
    [data],
  );
  return { listing, entries, queryKey };
}

function useFolder(
  app: FolderProps["app"],
  computerId: string,
  path: string,
  active: boolean,
) {
  const { listing, entries, queryKey } = useFolderEntries(
    app,
    computerId,
    path,
    active,
  );
  const { refetch, fetchNextPage, isFetchingNextPage, isFetchNextPageError } =
    listing;
  const retry = useCallback(() => {
    void (isFetchNextPageError ? fetchNextPage() : refetch());
  }, [refetch, fetchNextPage, isFetchNextPageError]);
  // A person asked for the next page, so each failure of it is said, also
  // during a streak of failed background reads.
  const scope = JSON.stringify([
    ...queryKey,
    isFetchingNextPage ? "asked" : isFetchNextPageError ? "refused" : "read",
  ]);
  useReportFailureOnce(
    JSON.stringify(queryKey),
    "Could not list this folder",
    listing,
    scope,
    retry,
  );
  return { listing, entries };
}
function FolderListing(props: FolderProps) {
  const folder = useFolder(
    props.app,
    props.computerId,
    props.path,
    props.active,
  );
  return <FolderRows {...props} folder={folder} />;
}

function FolderRows({
  active,
  app,
  computerId,
  path,
  depth,
  open,
  selected,
  unsaved,
  onToggle,
  onSelect,
  folder: { listing, entries: listed },
}: FolderProps & { folder: ReturnType<typeof useFolder> }) {
  if (listing.isPending)
    return (
      <div
        role="status"
        aria-label="Loading files"
        aria-busy="true"
        className="py-xs"
        style={{ paddingLeft: `${String(depth * 16 + 28)}px` }}
      >
        <Skeleton className="block h-8 w-3/4 motion-reduce:animate-none" />
      </div>
    );
  if (listed === undefined)
    return (
      <EmptyState
        variant="list"
        title="This folder couldn't be read"
        description={failureReason(listing.error)}
      />
    );
  const entries = [...listed].sort(
    (a, b) =>
      Number(b.type === "directory") - Number(a.type === "directory") ||
      a.name.localeCompare(b.name),
  );
  return (
    <ul
      className="m-0 list-none p-0"
      aria-label={depth === 0 ? "Files" : undefined}
    >
      {entries.map((entry) => {
        const entryPath = join(path, entry.name);
        const directory = entry.type === "directory";
        const expanded = directory && open.has(entryPath);
        const mark = unsavedMark(unsaved, entryPath, directory);
        return (
          <li key={entry.name}>
            <button
              type="button"
              aria-expanded={directory ? expanded : undefined}
              aria-current={entryPath === selected ? "true" : undefined}
              data-file-path={entryPath}
              className={cn(
                "flex h-7 w-full items-center gap-xs rounded-field border-l-2 border-transparent pr-sm text-left font-mono text-xs hover:bg-base-200/70",
                entryPath === selected && "border-secondary bg-base-200/70",
              )}
              style={{ paddingLeft: `${String(depth * 16 + 4)}px` }}
              onClick={() => {
                if (directory) onToggle(entryPath);
                else onSelect(entryPath, entry);
              }}
            >
              <span className="flex w-4 shrink-0 justify-center text-(--stipe-fg-muted)">
                {directory ? (
                  expanded ? (
                    <ChevronDown aria-hidden="true" className="size-3.5" />
                  ) : (
                    <ChevronRight aria-hidden="true" className="size-3.5" />
                  )
                ) : null}
              </span>
              {directory ? (
                <Folder
                  aria-hidden="true"
                  className="size-4 shrink-0 text-(--stipe-fg-muted)"
                />
              ) : (
                <File
                  aria-hidden="true"
                  className="size-4 shrink-0 text-(--stipe-fg-muted)"
                />
              )}
              <span className="truncate">
                {entry.name}
                {directory ? "/" : ""}
              </span>
              {mark === null ? null : (
                <Status
                  size="compact"
                  tone="warning"
                  className="ml-auto shrink-0"
                  title={mark}
                  label={<span className="sr-only">{mark}</span>}
                />
              )}
            </button>
            {expanded ? (
              <FolderListing
                active={active}
                app={app}
                computerId={computerId}
                path={entryPath}
                depth={depth + 1}
                open={open}
                selected={selected}
                unsaved={unsaved}
                onToggle={onToggle}
                onSelect={onSelect}
              />
            ) : null}
          </li>
        );
      })}
      {listing.hasNextPage ? (
        <li>
          <Button
            size="xs"
            variant="link"
            style={{ marginLeft: `${String(depth * 16 + 24)}px` }}
            disabled={listing.isFetchingNextPage}
            onClick={() => {
              void listing.fetchNextPage();
            }}
          >
            Show more
          </Button>
        </li>
      ) : null}
    </ul>
  );
}

function FileView({
  app,
  computerId,
  path,
  chosen,
  active,
  onOpenInTerminal,
}: {
  active: boolean;
  onOpenInTerminal?: (directory: string) => void;
  app: Pick<AppRoot, "capabilities">;
  computerId: string;
  path: string;
  /** The row as it was when the file was chosen. */
  chosen: Entry;
}) {
  // A command can rewrite the open file: its folder's own read says so, and
  // keeps saying so after the folder is closed in the tree.
  const folder = useFolderEntries(
    app,
    computerId,
    path.slice(0, path.lastIndexOf("/")) || "/",
    active,
  );
  const current = folder.entries?.find((row) => row.name === chosen.name);
  const gone =
    current === undefined &&
    folder.entries !== undefined &&
    !folder.listing.hasNextPage;
  const entry = current ?? chosen;
  const tooLarge = entry.size > READ_LIMIT_BYTES;
  const file = useQuery({
    queryKey: fileKeys.file(computerId, path, entry.modifiedAt),
    enabled: !tooLarge && !gone,
    // The text on screen stays until its newer version has been read.
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const text = await (
        await readComputerFile(app.capabilities, { path }, { signal })
      ).text();
      return text.includes("\u0000") ? null : text;
    },
  });
  const { refetch } = file;
  const retry = useCallback(() => {
    void refetch();
  }, [refetch]);
  useReportFailureOnce(
    JSON.stringify(fileKeys.file(computerId, path, entry.modifiedAt)),
    "Could not read this file",
    file,
    path,
    retry,
  );
  const source = file.data?.replace(/\n$/u, "");
  const lines = source === undefined ? null : source.split("\n");
  const modified = formatDuration((Date.now() - entry.modifiedAt) / 1000);
  return (
    <section aria-label={path} className="flex min-h-0 min-w-0 flex-col gap-sm">
      <div className="flex h-8 shrink-0 items-center gap-md">
        <span className="min-w-0 flex-1 truncate font-mono text-sm">
          {path.startsWith(`${workspaceRoot}/`)
            ? path.slice(workspaceRoot.length + 1)
            : path}
        </span>
        <span className="flex max-w-1/3 min-w-0 items-center gap-xs font-mono text-xs text-(--stipe-fg-muted) @3xl:max-w-2/3">
          {lines ? (
            <span className="shrink-0">{String(lines.length)} lines</span>
          ) : null}
          <span className="truncate">
            {lines ? "· " : ""}
            {formatBytes(entry.size)} · modified {modified} ago
          </span>
        </span>
        {onOpenInTerminal ? (
          <IconButton
            aria-label="Open in terminal"
            title="Open in terminal"
            icon={<Terminal />}
            onClick={() => {
              onOpenInTerminal(path.slice(0, path.lastIndexOf("/")) || "/");
            }}
          />
        ) : null}
        <IconButton
          aria-label="Copy path"
          title="Copy path"
          icon={<Copy />}
          onClick={() => {
            void navigator.clipboard.writeText(path).then(
              () => {
                toast.success("Copied the path", { id: "path-copied" });
              },
              (cause: unknown) => {
                reportCatchFailure("Could not copy the path", cause);
              },
            );
          }}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-box border border-base-300 bg-base-300 shed-code-well">
        {gone ? (
          <EmptyState
            variant="list"
            title="This file is no longer here"
            description="It was moved or deleted on the Computer."
          />
        ) : tooLarge ? (
          <EmptyState
            variant="list"
            title="This file is too large to read here"
            description="Open it in the terminal."
            actions={
              onOpenInTerminal ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onOpenInTerminal(
                      path.slice(0, path.lastIndexOf("/")) || "/",
                    );
                  }}
                >
                  Open in terminal
                </Button>
              ) : undefined
            }
          />
        ) : file.isPending ? (
          <LoadingState
            className="p-md"
            size="sm"
            message="Reading file"
            framed={false}
          />
        ) : file.data === null ? (
          <EmptyState
            variant="list"
            title="This file isn't text"
            description="Open it in the terminal."
            actions={
              onOpenInTerminal ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onOpenInTerminal(
                      path.slice(0, path.lastIndexOf("/")) || "/",
                    );
                  }}
                >
                  Open in terminal
                </Button>
              ) : undefined
            }
          />
        ) : lines ? (
          <div className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-md p-md font-mono text-xs leading-5">
            <span
              aria-hidden="true"
              className="whitespace-pre select-none text-right text-(--stipe-fg-muted)"
            >
              {lines.map((_, index) => `${String(index + 1)}\n`).join("")}
            </span>
            <div
              className="shed-file-source [&_pre]:m-0 [&_pre]:bg-transparent [&_pre]:p-0 [&_pre]:font-mono [&_pre]:text-xs [&_pre]:leading-5"
              dangerouslySetInnerHTML={{
                __html: highlightToHtml(source ?? "", path.split(".").at(-1)),
              }}
            />
          </div>
        ) : (
          <EmptyState
            variant="list"
            title="This file couldn't be read"
            description={failureReason(file.error)}
          />
        )}
      </div>
    </section>
  );
}
