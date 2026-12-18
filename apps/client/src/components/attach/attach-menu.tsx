'use client';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@conduit/ui/components/dropdown-menu';
import {
  createFileInputController,
  FileInput,
} from '@conduit/ui/components/file-input';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@conduit/ui/components/tooltip';
import {
  IconDeviceDesktopUp,
  IconFileCode,
  IconFiles,
} from '@tabler/icons-react';
import { type ComponentProps, type ReactElement, useState } from 'react';

import { FilesDialog } from './files-dialog';
import { SnippetDialog } from './snippet-dialog';

type AttachFiles = Omit<
  ComponentProps<typeof FilesDialog>,
  'open' | 'onOpenChange' | 'onUpload'
>;

export function AttachMenu({
  trigger,
  onFiles,
  accept,
  full,
  files,
}: {
  /** The paperclip button, styled for its composer. */
  trigger: ReactElement;
  onFiles: (files: File[]) => void;
  /** What the device picker offers, as the input's `accept`. */
  accept?: string;
  /** Why no more files can join, such as "Up to 4 files". */
  full?: string;
  files?: AttachFiles;
}) {
  const [picker] = useState(createFileInputController);
  const [snippetOpen, setSnippetOpen] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);

  return (
    <>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                render={trigger}
                aria-label="Attach"
                onMouseDown={(event) => event.preventDefault()}
              />
            }
          />
          <TooltipContent>{full ?? 'Attach'}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent side="top" align="start" className="w-fit">
          <DropdownMenuItem
            disabled={!files || Boolean(full)}
            onClick={() => setFilesOpen(true)}
          >
            <IconFiles data-slot="icon" />
            Files
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={Boolean(full)}
            onClick={() => setSnippetOpen(true)}
          >
            <IconFileCode data-slot="icon" />
            Snippet
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={Boolean(full)}
            onClick={() => picker.open()}
          >
            <IconDeviceDesktopUp data-slot="icon" />
            Upload from your device
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <FileInput
        controller={picker}
        aria-label="Attach files"
        multiple
        disabled={Boolean(full)}
        accept={accept}
        value={[]}
        onValueChange={onFiles}
      />
      {files && (
        <FilesDialog
          {...files}
          open={filesOpen}
          onOpenChange={setFilesOpen}
          onUpload={() => {
            setFilesOpen(false);
            picker.open();
          }}
        />
      )}
      <SnippetDialog
        open={snippetOpen}
        onOpenChange={setSnippetOpen}
        onCreate={(file) => onFiles([file])}
        roomId={files?.targetRoomId}
      />
    </>
  );
}
