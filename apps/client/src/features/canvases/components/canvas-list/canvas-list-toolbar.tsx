'use client';

import { CANVAS_TITLE_MAX } from '@conduit/contract';
import { Button } from '@conduit/ui/components/button';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@conduit/ui/components/input-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@conduit/ui/components/select';
import { Skeleton } from '@conduit/ui/components/skeleton';
import { toast } from '@conduit/ui/components/toast';
import { IconPlus, IconSearch, IconX } from '@tabler/icons-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useQueryStates } from 'nuqs';
import { useState } from 'react';

import { StatusButton } from '@/components/async/status-button';
import { useCreateCanvas } from '@/services/canvases/hooks';

import { canvasListParams, SCOPES } from './canvas-list-params';

export function CanvasListNewButton() {
  const router = useRouter();
  const create = useCreateCanvas();

  return (
    <StatusButton
      size="sm"
      status={create.isPending ? 'loading' : 'idle'}
      onClick={() =>
        create.mutate(
          {},
          {
            onSuccess: (canvas) =>
              router.push(`/canvases/${canvas.id}` as Route),
            onError: (error) => toast.error(error.message),
          }
        )
      }
    >
      <IconPlus data-icon="inline-start" />
      New canvas
    </StatusButton>
  );
}

function CanvasListSearch() {
  const [{ q }, setParams] = useQueryStates(canvasListParams);
  const [opened, setOpened] = useState(false);

  if (!opened && !q) {
    return (
      <Button
        variant="outline"
        size="icon-sm"
        aria-label="Search canvases"
        onClick={() => setOpened(true)}
      >
        <IconSearch />
      </Button>
    );
  }

  const clear = () => {
    void setParams({ q: null });
    setOpened(false);
  };

  return (
    <InputGroup className="h-8 w-40 sm:w-56">
      <InputGroupAddon>
        <IconSearch />
      </InputGroupAddon>
      <InputGroupInput
        type="search"
        aria-label="Search canvases"
        placeholder="Search canvases"
        autoFocus={opened}
        maxLength={CANVAS_TITLE_MAX}
        value={q}
        onChange={(event) => void setParams({ q: event.target.value })}
        onBlur={() => {
          if (!q) setOpened(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            clear();
          }
        }}
        className="[&::-webkit-search-cancel-button]:hidden"
      />
      {q && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            aria-label="Clear search"
            onClick={clear}
          >
            <IconX />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}

export function CanvasListToolbar() {
  const [{ scope }, setParams] = useQueryStates(canvasListParams);

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-4">
      <Select
        items={[...SCOPES]}
        value={scope}
        onValueChange={(next) =>
          void setParams({ scope: next === 'all' ? null : next })
        }
      >
        <SelectTrigger size="sm" aria-label="Show">
          <span className="text-muted-foreground">Show</span>
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="start">
          {SCOPES.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <CanvasListSearch />
    </div>
  );
}

export function CanvasListToolbarSkeleton() {
  return (
    <div className="flex shrink-0 items-center gap-2 px-4 py-4">
      <Skeleton className="h-8 w-28" />
      <Skeleton className="size-8" />
    </div>
  );
}
