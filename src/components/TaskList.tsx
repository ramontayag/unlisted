import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import type { CommentItem, PhotoItem, SectionItem, TaskItem } from '../crdt/listDoc';
import { TaskRow } from './TaskRow';
import { UNGROUPED_SECTION_FILTER, type SectionFilter } from './SectionsNav';

type DragState =
  | {
      kind: 'task';
      id: string;
      sourceSectionId: string | null;
      pointerId: number;
      startX: number;
      startY: number;
      lastY: number;
      active: boolean;
      dropSectionId: string | null;
      dropIndex: number;
    }
  | {
      kind: 'section';
      id: string;
      pointerId: number;
      startX: number;
      startY: number;
      lastY: number;
      active: boolean;
      dropIndex: number;
    };

type DragVisual =
  | {
      kind: 'task';
      id: string;
      sourceSectionId: string | null;
      dropSectionId: string | null;
      dropIndex: number;
    }
  | {
      kind: 'section';
      id: string;
      dropIndex: number;
    };

const DRAG_THRESHOLD_PX = 4;
const AUTO_SCROLL_EDGE_PX = 56;
const AUTO_SCROLL_MAX_STEP_PX = 12;

function findTaskDropTarget(
  root: HTMLElement,
  clientY: number,
  draggedTaskId: string,
): { sectionId: string | null; index: number } | null {
  const containers = Array.from(
    root.querySelectorAll<HTMLElement>('[data-drop-section]'),
  );
  if (containers.length === 0) return null;

  let chosen = containers[0];
  let bestDistance = Infinity;
  for (const el of containers) {
    const rect = el.getBoundingClientRect();
    if (clientY >= rect.top && clientY <= rect.bottom) {
      chosen = el;
      break;
    }
    const dist =
      clientY < rect.top ? rect.top - clientY : clientY - rect.bottom;
    if (dist < bestDistance) {
      bestDistance = dist;
      chosen = el;
    }
  }

  const rawSection = chosen.dataset.dropSection ?? '';
  const sectionId = rawSection === '' ? null : rawSection;
  const rows = Array.from(
    chosen.querySelectorAll<HTMLElement>('[data-task-id]'),
  ).filter((el) => el.dataset.taskId !== draggedTaskId);

  for (let i = 0; i < rows.length; i += 1) {
    const rect = rows[i].getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) {
      return { sectionId, index: i };
    }
  }

  return { sectionId, index: rows.length };
}

function findSectionDropIndex(
  root: HTMLElement,
  clientY: number,
  draggedSectionId: string,
): number | null {
  const items = Array.from(
    root.querySelectorAll<HTMLElement>('[data-section-id]'),
  ).filter((el) => el.dataset.sectionId !== draggedSectionId);
  if (items.length === 0) return null;

  for (let i = 0; i < items.length; i += 1) {
    const rect = items[i].getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) {
      return i;
    }
  }

  return items.length;
}

export interface TaskListProps {
  sections: SectionItem[];
  tasks: TaskItem[];
  comments: CommentItem[];
  photos?: PhotoItem[];
  displayName?: string;
  deviceId?: string;
  selectedView?: SectionFilter;
  collapsedSectionIds: ReadonlySet<string>;
  scrollContainerRef?: RefObject<HTMLElement | null>;
  onToggleSectionCollapse: (sectionId: string) => void;
  onExpandSection?: (sectionId: string) => void;
  onToggle: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onSetTaskSection: (taskId: string, sectionId: string | null) => void;
  onMoveTask: (
    taskId: string,
    targetSectionId: string | null,
    targetIndex: number,
  ) => void;
  onDelete: (id: string) => void;
  onOpenComments: (id: string) => void;
  onClearCompleted: (sectionId?: string | null) => void;
  onAddSection: (title: string) => void;
  onRenameSection: (id: string, title: string) => void;
  onMoveSection: (id: string, direction: 'up' | 'down') => void;
  onMoveSectionToIndex: (id: string, targetIndex: number) => void;
  onDeleteSection: (id: string) => void;
  onSelectSectionForComposer: (sectionId: string) => void;
}

export function TaskList({
  sections,
  tasks,
  comments,
  photos = [],
  displayName,
  deviceId,
  selectedView = 'all',
  collapsedSectionIds,
  scrollContainerRef,
  onToggleSectionCollapse,
  onExpandSection,
  onToggle,
  onRename,
  onSetTaskSection,
  onMoveTask,
  onDelete,
  onOpenComments,
  onClearCompleted,
  onAddSection,
  onRenameSection,
  onMoveSection,
  onMoveSectionToIndex,
  onDeleteSection,
  onSelectSectionForComposer,
}: TaskListProps) {
  const [creatingSection, setCreatingSection] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [managingSectionId, setManagingSectionId] = useState<string | null>(null);
  const [renamingSectionId, setRenamingSectionId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const rafRef = useRef<number | null>(null);
  const cleanupDragListenersRef = useRef<(() => void) | null>(null);
  const latestCallbacksRef = useRef({
    onMoveTask,
    onMoveSectionToIndex,
    onExpandSection,
    collapsedSectionIds,
  });
  latestCallbacksRef.current = {
    onMoveTask,
    onMoveSectionToIndex,
    onExpandSection,
    collapsedSectionIds,
  };

  const stopDrag = useCallback((commit: boolean) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    cleanupDragListenersRef.current?.();
    cleanupDragListenersRef.current = null;
    if (typeof document !== 'undefined') {
      document.body.classList.remove('is-dragging');
    }

    const drag = dragRef.current;
    dragRef.current = null;
    setDragVisual(null);

    if (!commit || !drag || !drag.active) return;

    const callbacks = latestCallbacksRef.current;
    if (drag.kind === 'task') {
      callbacks.onMoveTask(drag.id, drag.dropSectionId, drag.dropIndex);
      if (
        drag.dropSectionId !== null &&
        callbacks.collapsedSectionIds.has(drag.dropSectionId)
      ) {
        callbacks.onExpandSection?.(drag.dropSectionId);
      }
    } else {
      callbacks.onMoveSectionToIndex(drag.id, drag.dropIndex);
    }
  }, []);

  useEffect(() => {
    return () => {
      stopDrag(false);
    };
  }, [stopDrag]);

  const updateDropTarget = useCallback((clientY: number) => {
    const drag = dragRef.current;
    const root = rootRef.current;
    if (!drag || !root) return;

    drag.lastY = clientY;

    if (drag.kind === 'task') {
      const target = findTaskDropTarget(root, clientY, drag.id);
      if (!target) return;
      const changed =
        !drag.active ||
        drag.dropSectionId !== target.sectionId ||
        drag.dropIndex !== target.index;
      drag.active = true;
      drag.dropSectionId = target.sectionId;
      drag.dropIndex = target.index;
      if (changed) {
        setDragVisual({
          kind: 'task',
          id: drag.id,
          sourceSectionId: drag.sourceSectionId,
          dropSectionId: target.sectionId,
          dropIndex: target.index,
        });
      }
    } else {
      const dropIndex = findSectionDropIndex(root, clientY, drag.id);
      if (dropIndex === null) return;
      const changed = !drag.active || drag.dropIndex !== dropIndex;
      drag.active = true;
      drag.dropIndex = dropIndex;
      if (changed) {
        setDragVisual({
          kind: 'section',
          id: drag.id,
          dropIndex,
        });
      }
    }
  }, []);

  const tickAutoScroll = useCallback(() => {
    const drag = dragRef.current;
    const scroller = scrollContainerRef?.current;
    if (!drag || !drag.active || !scroller) {
      rafRef.current = null;
      return;
    }

    const rect = scroller.getBoundingClientRect();
    let delta = 0;
    if (drag.lastY < rect.top + AUTO_SCROLL_EDGE_PX) {
      const ratio = Math.min(
        1,
        (rect.top + AUTO_SCROLL_EDGE_PX - drag.lastY) / AUTO_SCROLL_EDGE_PX,
      );
      delta = -Math.ceil(ratio * AUTO_SCROLL_MAX_STEP_PX);
    } else if (drag.lastY > rect.bottom - AUTO_SCROLL_EDGE_PX) {
      const ratio = Math.min(
        1,
        (drag.lastY - (rect.bottom - AUTO_SCROLL_EDGE_PX)) / AUTO_SCROLL_EDGE_PX,
      );
      delta = Math.ceil(ratio * AUTO_SCROLL_MAX_STEP_PX);
    }

    if (delta !== 0) {
      scroller.scrollTop += delta;
      updateDropTarget(drag.lastY);
    }

    rafRef.current = requestAnimationFrame(tickAutoScroll);
  }, [scrollContainerRef, updateDropTarget]);

  const attachDragListeners = useCallback(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;

      if (!drag.active) {
        const dist = Math.hypot(
          e.clientX - drag.startX,
          e.clientY - drag.startY,
        );
        if (dist < DRAG_THRESHOLD_PX) return;
        if (typeof document !== 'undefined') {
          document.body.classList.add('is-dragging');
        }
        updateDropTarget(e.clientY);
        if (scrollContainerRef?.current && rafRef.current === null) {
          rafRef.current = requestAnimationFrame(tickAutoScroll);
        }
      } else {
        e.preventDefault();
        updateDropTarget(e.clientY);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      stopDrag(true);
    };

    const onPointerCancel = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      stopDrag(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        stopDrag(false);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);

    cleanupDragListenersRef.current = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [scrollContainerRef, stopDrag, tickAutoScroll, updateDropTarget]);

  const handleTaskDragStart = useCallback(
    (taskId: string, sourceSectionId: string | null, e: ReactPointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
      stopDrag(false);
      dragRef.current = {
        kind: 'task',
        id: taskId,
        sourceSectionId,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastY: e.clientY,
        active: false,
        dropSectionId: sourceSectionId,
        dropIndex: 0,
      };
      attachDragListeners();
    },
    [attachDragListeners, stopDrag],
  );

  const handleSectionDragStart = useCallback(
    (sectionId: string, currentIndex: number, e: ReactPointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
      stopDrag(false);
      setManagingSectionId(null);
      dragRef.current = {
        kind: 'section',
        id: sectionId,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastY: e.clientY,
        active: false,
        dropIndex: currentIndex,
      };
      attachDragListeners();
    },
    [attachDragListeners, stopDrag],
  );

  const handleCreateSection = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newSectionTitle.trim();
    if (!trimmed) return;
    onAddSection(trimmed);
    setNewSectionTitle('');
    setCreatingSection(false);
  };

  const handleSaveRename = (e: FormEvent, id: string) => {
    e.preventDefault();
    const trimmed = renameDraft.trim();
    if (trimmed) {
      onRenameSection(id, trimmed);
    }
    setRenamingSectionId(null);
    setRenameDraft('');
  };

  const commentCounts = new Map<string, number>();
  for (const comment of comments) {
    commentCounts.set(comment.taskId, (commentCounts.get(comment.taskId) ?? 0) + 1);
  }
  const photoCounts = new Map<string, number>();
  for (const photo of photos) {
    photoCounts.set(photo.taskId, (photoCounts.get(photo.taskId) ?? 0) + 1);
  }

  const isUngroupedView = selectedView === UNGROUPED_SECTION_FILTER;
  const focusedSection =
    selectedView !== 'all' && !isUngroupedView
      ? (sections.find((s) => s.id === selectedView) ?? null)
      : null;
  const isFiltered = isUngroupedView || focusedSection !== null;
  const visibleSections = isFiltered
    ? focusedSection
      ? [focusedSection]
      : []
    : sections;

  const active = tasks.filter((t) => !t.completed);
  const completed = tasks.filter((t) => {
    if (!t.completed) return false;
    if (!isFiltered) return true;
    if (isUngroupedView) return !t.sectionId;
    return focusedSection ? t.sectionId === focusedSection.id : true;
  });
  const clearCompletedTarget = isUngroupedView
    ? null
    : focusedSection
      ? focusedSection.id
      : undefined;
  const ungroupedActive = active.filter((t) => !t.sectionId);
  const visibleUngroupedActive =
    !isFiltered || isUngroupedView ? ungroupedActive : [];
  const activeBySection = new Map<string, TaskItem[]>();
  for (const section of sections) {
    activeBySection.set(section.id, []);
  }
  for (const task of active) {
    if (task.sectionId && activeBySection.has(task.sectionId)) {
      activeBySection.get(task.sectionId)!.push(task);
    }
  }

  const canDragTask = isFiltered
    ? (isUngroupedView
        ? visibleUngroupedActive.length > 1
        : focusedSection
          ? (activeBySection.get(focusedSection.id)?.length ?? 0) > 1
          : false)
    : active.length > 1 || sections.length > 0;
  const canDragSection = !isFiltered && sections.length > 1;

  const handleTaskKeyboardMove = (taskId: string, direction: 'up' | 'down') => {
    const task = active.find((t) => t.id === taskId);
    if (!task) return;
    const bucket =
      task.sectionId && activeBySection.has(task.sectionId)
        ? activeBySection.get(task.sectionId)!
        : ungroupedActive;
    const index = bucket.findIndex((t) => t.id === taskId);
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (index === -1 || targetIndex < 0 || targetIndex >= bucket.length) return;
    onMoveTask(taskId, task.sectionId, targetIndex);
  };

  const getRowDropIndicator = (
    task: TaskItem,
    bucket: TaskItem[],
    sectionId: string | null,
  ): 'before' | 'after' | null => {
    if (
      dragVisual?.kind !== 'task' ||
      dragVisual.dropSectionId !== sectionId
    ) {
      return null;
    }
    const visible = bucket.filter((t) => t.id !== dragVisual.id);
    if (visible.length === 0) return null;
    if (dragVisual.dropIndex < visible.length) {
      return visible[dragVisual.dropIndex].id === task.id ? 'before' : null;
    }
    return visible[visible.length - 1].id === task.id ? 'after' : null;
  };

  const getSectionDropClass = (sectionId: string): string => {
    if (dragVisual?.kind !== 'section') return '';
    const others = sections.filter((s) => s.id !== dragVisual.id);
    if (others.length === 0) return '';
    if (dragVisual.dropIndex < others.length) {
      return others[dragVisual.dropIndex].id === sectionId
        ? ' task-section--drop-before'
        : '';
    }
    return others[others.length - 1].id === sectionId
      ? ' task-section--drop-after'
      : '';
  };

  const renderTaskRow = (
    task: TaskItem,
    bucket: TaskItem[],
    sectionId: string | null,
  ) => (
    <TaskRow
      key={task.id}
      task={task}
      commentCount={commentCounts.get(task.id) ?? 0}
      photoCount={photoCounts.get(task.id) ?? 0}
      sections={sections}
      displayName={displayName}
      deviceId={deviceId}
      canDrag={!task.completed && canDragTask}
      isDragging={dragVisual?.kind === 'task' && dragVisual.id === task.id}
      dropIndicator={
        task.completed ? null : getRowDropIndicator(task, bucket, sectionId)
      }
      onDragStart={(id, e) => handleTaskDragStart(id, task.sectionId, e)}
      onKeyboardMove={handleTaskKeyboardMove}
      onToggle={onToggle}
      onRename={onRename}
      onSetSection={onSetTaskSection}
      onDelete={onDelete}
      onOpenComments={onOpenComments}
    />
  );

  const renderAddSectionControl = () =>
    creatingSection ? (
      <form className="section-create-form" onSubmit={handleCreateSection}>
        <label htmlFor="new-section-input" className="sr-only">
          Section name
        </label>
        <input
          id="new-section-input"
          type="text"
          className="field-input"
          placeholder="Section name…"
          value={newSectionTitle}
          onChange={(e) => setNewSectionTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setCreatingSection(false);
              setNewSectionTitle('');
            }
          }}
          autoFocus
          maxLength={40}
          enterKeyHint="done"
        />
        <button
          type="submit"
          className="btn-secondary btn-inline"
          disabled={newSectionTitle.trim().length === 0}
        >
          Add
        </button>
        <button
          type="button"
          className="text-action"
          onClick={() => {
            setCreatingSection(false);
            setNewSectionTitle('');
          }}
        >
          Cancel
        </button>
      </form>
    ) : (
      <button
        type="button"
        className="text-action text-action--flush"
        onClick={() => setCreatingSection(true)}
      >
        + Add section
      </button>
    );

  if (tasks.length === 0 && sections.length === 0) {
    return (
      <div className="task-list-root">
        <section className="empty-state" aria-label="Empty list">
          <div className="empty-mark" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <h2 className="empty-title">Empty list</h2>
          <p className="empty-copy">
            Add your first item below.
          </p>
        </section>
        <div className="list-footer-actions">{renderAddSectionControl()}</div>
      </div>
    );
  }

  const showUngroupedDropZone =
    !isFiltered &&
    dragVisual?.kind === 'task' &&
    dragVisual.sourceSectionId !== null &&
    visibleUngroupedActive.length === 0;

  return (
    <div className="task-list-root" ref={rootRef}>
      {showUngroupedDropZone && (
        <div
          className={`drop-zone-ungrouped${dragVisual.dropSectionId === null ? ' drop-zone-ungrouped--active' : ''}`}
          data-drop-section=""
        >
          No section
        </div>
      )}

      {visibleUngroupedActive.length > 0 && (
        <section
          className={`task-section${dragVisual?.kind === 'task' && dragVisual.dropSectionId === null && visibleUngroupedActive.every((t) => t.id === dragVisual.id) ? ' task-section--drop-inside' : ''}`}
          aria-label="Active items"
          data-drop-section=""
        >
          {isUngroupedView && (
            <div className="section-header">
              <span className="section-label">
                No section ({visibleUngroupedActive.length})
              </span>
            </div>
          )}
          <ul className="task-list">
            {visibleUngroupedActive.map((task) =>
              renderTaskRow(task, visibleUngroupedActive, null),
            )}
          </ul>
        </section>
      )}

      {isUngroupedView && visibleUngroupedActive.length === 0 && completed.length === 0 && (
        <section className="task-section" aria-label="No section">
          <div className="section-header">
            <span className="section-label">No section (0)</span>
          </div>
          <p className="section-empty">No items yet.</p>
        </section>
      )}

      {visibleSections.map((section, index) => {
        const sectionTasks = activeBySection.get(section.id) ?? [];
        const isCollapsed = isFiltered ? false : collapsedSectionIds.has(section.id);
        const isRenaming = renamingSectionId === section.id;
        const isManaging = managingSectionId === section.id;
        const isDraggingSection =
          dragVisual?.kind === 'section' && dragVisual.id === section.id;
        const visibleSiblings =
          dragVisual?.kind === 'task'
            ? sectionTasks.filter((t) => t.id !== dragVisual.id)
            : sectionTasks;
        const highlightSectionDrop =
          dragVisual?.kind === 'task' &&
          dragVisual.dropSectionId === section.id &&
          (isCollapsed || visibleSiblings.length === 0);

        return (
          <section
            key={section.id}
            className={`task-section${isDraggingSection ? ' task-section--dragging' : ''}${getSectionDropClass(section.id)}${highlightSectionDrop ? ' task-section--drop-inside' : ''}`}
            aria-label={section.title}
            data-section-id={section.id}
            data-drop-section={section.id}
          >
            <div className="section-header">
              {isRenaming ? (
                <form
                  className="section-rename-form"
                  onSubmit={(e) => handleSaveRename(e, section.id)}
                >
                  <label htmlFor={`rename-section-${section.id}`} className="sr-only">
                    Rename section
                  </label>
                  <input
                    id={`rename-section-${section.id}`}
                    type="text"
                    className="field-input"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setRenamingSectionId(null);
                        setRenameDraft('');
                      }
                    }}
                    autoFocus
                    maxLength={40}
                    enterKeyHint="done"
                  />
                  <button
                    type="submit"
                    className="btn-secondary btn-inline"
                    disabled={renameDraft.trim().length === 0}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className="text-action"
                    onClick={() => {
                      setRenamingSectionId(null);
                      setRenameDraft('');
                    }}
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <div className="section-heading-group">
                    {canDragSection && (
                      <button
                        type="button"
                        className="drag-handle drag-handle--section"
                        aria-label={`Reorder section "${section.title}"`}
                        title="Drag to reorder section"
                        onPointerDown={(e) =>
                          handleSectionDragStart(section.id, index, e)
                        }
                        onDragStart={(e) => e.preventDefault()}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            onMoveSection(section.id, 'up');
                          } else if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            onMoveSection(section.id, 'down');
                          }
                        }}
                      >
                        <svg width="10" height="14" viewBox="0 0 10 14" fill="none" aria-hidden="true">
                          <circle cx="2.5" cy="2.5" r="1.25" fill="currentColor" />
                          <circle cx="7.5" cy="2.5" r="1.25" fill="currentColor" />
                          <circle cx="2.5" cy="7" r="1.25" fill="currentColor" />
                          <circle cx="7.5" cy="7" r="1.25" fill="currentColor" />
                          <circle cx="2.5" cy="11.5" r="1.25" fill="currentColor" />
                          <circle cx="7.5" cy="11.5" r="1.25" fill="currentColor" />
                        </svg>
                      </button>
                    )}

                    {isFiltered ? (
                      <span className="section-label">
                        {section.title} ({sectionTasks.length})
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="section-toggle"
                        aria-expanded={!isCollapsed}
                        onClick={() => onToggleSectionCollapse(section.id)}
                      >
                        <svg
                          className={`section-chevron${isCollapsed ? ' section-chevron--collapsed' : ''}`}
                          width="12"
                          height="12"
                          viewBox="0 0 12 12"
                          fill="none"
                          aria-hidden="true"
                        >
                          <path
                            d="M3 4.5 6 7.5 9 4.5"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        <span className="section-label">
                          {section.title} ({sectionTasks.length})
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="section-actions">
                    {!isFiltered && (
                      <button
                        type="button"
                        className="section-action-btn"
                        onClick={() => onSelectSectionForComposer(section.id)}
                        aria-label={`Add item to ${section.title}`}
                        title={`Add to ${section.title}`}
                      >
                        +
                      </button>
                    )}
                    <button
                      type="button"
                      className="section-action-btn"
                      aria-expanded={isManaging}
                      onClick={() =>
                        setManagingSectionId(isManaging ? null : section.id)
                      }
                      aria-label={`Manage section ${section.title}`}
                      title="Manage section"
                    >
                      ⋯
                    </button>
                  </div>
                </>
              )}
            </div>

            {isManaging && !isRenaming && (
              <div className="section-manage-bar">
                <button
                  type="button"
                  className="text-action"
                  onClick={() => {
                    setManagingSectionId(null);
                    setRenamingSectionId(section.id);
                    setRenameDraft(section.title);
                  }}
                >
                  Rename
                </button>
                {!isFiltered && (
                  <>
                    <button
                      type="button"
                      className="text-action"
                      disabled={index === 0}
                      onClick={() => onMoveSection(section.id, 'up')}
                    >
                      Move up
                    </button>
                    <button
                      type="button"
                      className="text-action"
                      disabled={index === sections.length - 1}
                      onClick={() => onMoveSection(section.id, 'down')}
                    >
                      Move down
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="text-action text-action--danger"
                  onClick={() => {
                    setManagingSectionId(null);
                    onDeleteSection(section.id);
                  }}
                >
                  Delete
                </button>
              </div>
            )}

            {!isCollapsed &&
              (sectionTasks.length > 0 ? (
                <ul className="task-list">
                  {sectionTasks.map((task) =>
                    renderTaskRow(task, sectionTasks, section.id),
                  )}
                </ul>
              ) : (
                <p className="section-empty">No items yet.</p>
              ))}
          </section>
        );
      })}

      {sections.length === 0 && (
        <div className="list-footer-actions">{renderAddSectionControl()}</div>
      )}

      {completed.length > 0 && (
        <section className="task-section" aria-label="Completed items">
          <div className="section-header">
            <span className="section-label">Completed ({completed.length})</span>
            <button
              type="button"
              className="text-action"
              onClick={() => onClearCompleted(clearCompletedTarget)}
            >
              Clear completed
            </button>
          </div>
          <ul className="task-list">
            {completed.map((task) => renderTaskRow(task, completed, null))}
          </ul>
        </section>
      )}
    </div>
  );
}
