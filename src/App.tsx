import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import EditorRoot from '../graphical/editor-root';
import { isEditorInteraction } from '../graphical/interaction-boundary';
import { Header } from './components/Header';
import { ListsDrawer } from './components/ListsDrawer';
import {
  SectionsDrawer,
  SectionsNav,
  UNGROUPED_SECTION_FILTER,
  type SectionFilter,
} from './components/SectionsNav';
import { ShareDrawer } from './components/ShareDrawer';
import { SyncDrawer } from './components/SyncDrawer';
import { TaskCommentsDrawer } from './components/TaskCommentsDrawer';
import { TaskComposer } from './components/TaskComposer';
import { TaskList } from './components/TaskList';
import { UndoToast } from './components/UndoToast';
import { parsePastedTasks, type ParsedTaskInput } from './crdt/parseTaskList';
import { useUnlistedApp } from './state/useUnlistedApp';
import { useVisualViewport } from './state/useVisualViewport';

type OpenDrawer = 'none' | 'lists' | 'sections' | 'share' | 'sync';

function routeForState(drawer: OpenDrawer, hasCommentsOpen: boolean): string {
  if (hasCommentsOpen) return '/comments';
  if (drawer === 'lists') return '/lists';
  if (drawer === 'sections') return '/sections';
  if (drawer === 'share') return '/share';
  if (drawer === 'sync') return '/sync';
  return '/';
}

export function App() {
  const app = useUnlistedApp();
  const viewport = useVisualViewport();
  const mainRef = useRef<HTMLElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const [openDrawer, setOpenDrawer] = useState<OpenDrawer>('none');
  const [activeCommentTaskId, setActiveCommentTaskId] = useState<string | null>(null);
  const [allViewComposerSectionId, setAllViewComposerSectionId] = useState<string | null>(null);
  const [selectedViewByList, setSelectedViewByList] = useState<Record<string, SectionFilter>>({});
  const [collapsedByList, setCollapsedByList] = useState<Record<string, string[]>>({});

  useEffect(() => {
    setAllViewComposerSectionId(null);
  }, [app.activeListId]);

  useEffect(() => {
    if (
      allViewComposerSectionId &&
      !app.sections.some((s) => s.id === allViewComposerSectionId)
    ) {
      setAllViewComposerSectionId(null);
    }
  }, [allViewComposerSectionId, app.sections]);

  const hasSections = app.sections.length > 0;
  const hasUngroupedTasks = useMemo(
    () => app.tasks.some((t) => !t.sectionId),
    [app.tasks],
  );

  const rawSelectedView: SectionFilter = app.activeListId
    ? (selectedViewByList[app.activeListId] ?? 'all')
    : 'all';

  const selectedView: SectionFilter = useMemo(() => {
    if (!hasSections || rawSelectedView === 'all') return 'all';
    if (rawSelectedView === UNGROUPED_SECTION_FILTER) {
      return hasUngroupedTasks ? UNGROUPED_SECTION_FILTER : 'all';
    }
    return app.sections.some((s) => s.id === rawSelectedView) ? rawSelectedView : 'all';
  }, [hasSections, hasUngroupedTasks, rawSelectedView, app.sections]);

  const setSelectedView = useCallback(
    (nextView: SectionFilter) => {
      if (!app.activeListId) return;
      const listId = app.activeListId;
      setSelectedViewByList((prev) =>
        prev[listId] === nextView ? prev : { ...prev, [listId]: nextView },
      );
      mainRef.current?.scrollTo?.({ top: 0 });
    },
    [app.activeListId],
  );

  const composerSectionId =
    selectedView === 'all'
      ? allViewComposerSectionId
      : selectedView === UNGROUPED_SECTION_FILTER
        ? null
        : selectedView;

  const activeSectionMeta = useMemo(() => {
    const activeTasks = app.tasks.filter((t) => !t.completed);
    if (selectedView === 'all') {
      return { label: 'All', count: activeTasks.length };
    }
    if (selectedView === UNGROUPED_SECTION_FILTER) {
      return {
        label: 'No section',
        count: activeTasks.filter((t) => !t.sectionId).length,
      };
    }
    const section = app.sections.find((s) => s.id === selectedView);
    return {
      label: section?.title ?? 'All',
      count: section
        ? activeTasks.filter((t) => t.sectionId === section.id).length
        : activeTasks.length,
    };
  }, [app.sections, app.tasks, selectedView]);

  const collapsedSectionIds = useMemo(
    () => new Set(app.activeListId ? (collapsedByList[app.activeListId] ?? []) : []),
    [app.activeListId, collapsedByList],
  );

  const toggleSectionCollapse = useCallback(
    (sectionId: string) => {
      if (!app.activeListId) return;
      const listId = app.activeListId;
      setCollapsedByList((prev) => {
        const current = new Set(prev[listId] ?? []);
        if (current.has(sectionId)) {
          current.delete(sectionId);
        } else {
          current.add(sectionId);
        }
        return { ...prev, [listId]: Array.from(current) };
      });
    },
    [app.activeListId],
  );

  const expandSection = useCallback(
    (sectionId: string) => {
      if (!app.activeListId) return;
      const listId = app.activeListId;
      setCollapsedByList((prev) => {
        const current = prev[listId] ?? [];
        if (!current.includes(sectionId)) return prev;
        return { ...prev, [listId]: current.filter((id) => id !== sectionId) };
      });
    },
    [app.activeListId],
  );

  const selectSectionForComposer = useCallback(
    (sectionId: string) => {
      setAllViewComposerSectionId(sectionId);
      expandSection(sectionId);
      composerInputRef.current?.focus();
    },
    [expandSection],
  );

  const completedCount = app.tasks.filter((t) => t.completed).length;
  const activeCommentTask =
    activeCommentTaskId !== null
      ? (app.tasks.find((t) => t.id === activeCommentTaskId) ?? null)
      : null;
  const activeTaskComments = activeCommentTask
    ? app.comments.filter((c) => c.taskId === activeCommentTask.id)
    : [];
  const hasOverlayOpen = openDrawer !== 'none' || activeCommentTask !== null;
  const mainUndo = app.activeUndo
    ? {
        label: app.activeUndo.label,
        onUndo: app.undoDelete,
        onDismiss: app.dismissUndo,
      }
    : !hasOverlayOpen
      ? app.listUndo
        ? {
            label: app.listUndo.label,
            onUndo: () => void app.undoRemoveList(),
            onDismiss: app.dismissListUndo,
          }
        : app.commentUndo
          ? {
              label: app.commentUndo.label,
              onUndo: app.undoDeleteComment,
              onDismiss: app.dismissCommentUndo,
            }
          : app.relayUndo
            ? {
                label: app.relayUndo.label,
                onUndo: app.undoRemoveRelay,
                onDismiss: app.dismissRelayUndo,
              }
            : null
      : null;

  const handleAddTasks = useCallback(
    (items: ParsedTaskInput[]) => {
      app.addTasks(items, composerSectionId);
      mainRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' });
    },
    [app.addTasks, composerSectionId],
  );

  useEffect(() => {
    const isEditable = (node: EventTarget | Element | null) =>
      node instanceof HTMLElement &&
      (node.isContentEditable ||
        node.tagName === 'INPUT' ||
        node.tagName === 'TEXTAREA');

    const onWindowPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || hasOverlayOpen || isEditorInteraction(e)) return;
      if (isEditable(e.target) || isEditable(document.activeElement)) {
        return;
      }
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (!text) return;
      const parsed = parsePastedTasks(text);
      if (parsed.isBulk) {
        e.preventDefault();
        handleAddTasks(parsed.items);
      }
    };

    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
  }, [hasOverlayOpen, handleAddTasks]);

  useEffect(() => {
    if (!app.activeUndo) return;

    const isEditable = (node: EventTarget | Element | null) =>
      node instanceof HTMLElement &&
      (node.isContentEditable ||
        node.tagName === 'INPUT' ||
        node.tagName === 'TEXTAREA');

    const onKeyDown = (e: KeyboardEvent) => {
      if (hasOverlayOpen || isEditorInteraction(e)) return;
      if (isEditable(e.target) || isEditable(document.activeElement)) return;
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'z'
      ) {
        e.preventDefault();
        app.undoDelete();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [app.activeUndo, app.undoDelete, hasOverlayOpen]);

  return (
    <EditorRoot route={routeForState(openDrawer, activeCommentTask !== null)}>
      <div
        className="app-shell"
        data-has-sections={hasSections ? 'true' : undefined}
        data-keyboard-open={viewport.keyboardOpen ? 'true' : undefined}
        data-vv-offset={viewport.hasOffset ? 'true' : undefined}
      >
        <div className="app-layout">
          {hasSections && (
            <aside className="sections-rail" aria-label="Sections">
              <SectionsNav
                sections={app.sections}
                tasks={app.tasks}
                selectedView={selectedView}
                idPrefix="rail"
                onSelectView={setSelectedView}
                onAddSection={app.addSection}
              />
            </aside>
          )}

          <div className="app-content">
            <Header
              title={app.title}
              listCount={app.lists.length}
              completedCount={completedCount}
              totalCount={app.tasks.length}
              isOnline={app.isOnline}
              peerCount={app.peerCount}
              relayStatuses={app.relayStatuses}
              showSectionTrigger={hasSections}
              activeSectionLabel={activeSectionMeta.label}
              activeSectionCount={activeSectionMeta.count}
              onTitleChange={app.setTitle}
              onOpenLists={() => setOpenDrawer('lists')}
              onOpenSections={() => setOpenDrawer('sections')}
              onOpenSync={() => setOpenDrawer('sync')}
              onOpenShare={() => setOpenDrawer('share')}
            />

            <main className="app-main" ref={mainRef}>
              <div className="app-main-inner">
                <TaskList
                  sections={app.sections}
                  tasks={app.tasks}
                  comments={app.comments}
                  displayName={app.displayName}
                  deviceId={app.deviceId}
                  selectedView={selectedView}
                  collapsedSectionIds={collapsedSectionIds}
                  scrollContainerRef={mainRef}
                  onToggleSectionCollapse={toggleSectionCollapse}
                  onExpandSection={expandSection}
                  onToggle={app.toggleTask}
                  onRename={app.renameTask}
                  onSetTaskSection={app.setTaskSection}
                  onMoveTask={app.moveTask}
                  onDelete={app.deleteTask}
                  onOpenComments={(id) => {
                    setOpenDrawer('none');
                    setActiveCommentTaskId(id);
                  }}
                  onClearCompleted={app.clearCompleted}
                  onAddSection={(title) => {
                    app.addSection(title);
                  }}
                  onRenameSection={app.renameSection}
                  onMoveSection={app.moveSection}
                  onMoveSectionToIndex={app.moveSectionToIndex}
                  onDeleteSection={app.deleteSection}
                  onSelectSectionForComposer={selectSectionForComposer}
                />
              </div>
            </main>

            <UndoToast
              label={mainUndo?.label ?? null}
              onUndo={() => mainUndo?.onUndo()}
              onDismiss={() => mainUndo?.onDismiss()}
            />

            <div className="composer-dock">
              <TaskComposer
                sections={app.sections}
                activeSectionId={composerSectionId}
                showSectionPicker={selectedView === 'all'}
                onSelectSection={setAllViewComposerSectionId}
                onAddTask={(title) => {
                  app.addTask(title, composerSectionId);
                  if (!composerSectionId) {
                    mainRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' });
                  }
                }}
                onAddTasks={handleAddTasks}
                inputRef={composerInputRef}
              />
            </div>
          </div>
        </div>

        <ListsDrawer
          open={openDrawer === 'lists'}
          lists={app.lists}
          removedLists={app.removedLists}
          activeListId={app.activeListId}
          relayCount={app.relayUrls.length}
          undoLabel={app.listUndo?.label ?? null}
          onUndoRemove={() => void app.undoRemoveList()}
          onDismissUndo={app.dismissListUndo}
          onClose={() => setOpenDrawer('none')}
          onCreateNew={app.createNewList}
          onSelectList={app.switchToList}
          onOpenSecret={app.openSecretInput}
          onForgetList={app.forgetList}
          onRestoreList={app.restoreList}
          onPermanentlyDeleteList={app.permanentlyDeleteList}
          onOpenSync={() => setOpenDrawer('sync')}
        />

        {hasSections && (
          <SectionsDrawer
            open={openDrawer === 'sections'}
            sections={app.sections}
            tasks={app.tasks}
            selectedView={selectedView}
            onClose={() => setOpenDrawer('none')}
            onSelectView={setSelectedView}
            onAddSection={app.addSection}
          />
        )}

        <ShareDrawer
          open={openDrawer === 'share'}
          title={app.title}
          shareUrl={app.shareUrl}
          onClose={() => setOpenDrawer('none')}
        />

        <SyncDrawer
          open={openDrawer === 'sync'}
          isOnline={app.isOnline}
          peerCount={app.peerCount}
          relayUrls={app.relayUrls}
          relayStatuses={app.relayStatuses}
          storageStatus={app.storageStatus}
          notificationsSupported={app.notificationsSupported}
          notificationPermission={app.notificationPermission}
          notificationsEnabled={app.notificationsEnabled}
          undoLabel={app.relayUndo?.label ?? null}
          onUndoRemoveRelay={app.undoRemoveRelay}
          onDismissUndo={app.dismissRelayUndo}
          onClose={() => setOpenDrawer('none')}
          onToggleNotifications={app.toggleNotifications}
          onSendTestNotification={app.sendTestNotification}
          onAddRelay={app.addRelayUrl}
          onUpdateRelay={app.updateRelayUrl}
          onRemoveRelay={app.removeRelayUrl}
        />

        <TaskCommentsDrawer
          open={activeCommentTask !== null}
          task={activeCommentTask}
          comments={activeTaskComments}
          displayName={app.displayName}
          defaultDisplayName={app.defaultDisplayName}
          deviceId={app.deviceId}
          undoLabel={app.commentUndo?.label ?? null}
          onUndoDeleteComment={app.undoDeleteComment}
          onDismissUndo={app.dismissCommentUndo}
          onClose={() => setActiveCommentTaskId(null)}
          onDisplayNameChange={app.setDisplayName}
          onCommitDisplayName={app.commitDisplayName}
          onRandomizeDisplayName={app.randomizeDisplayName}
          onAddComment={app.addComment}
          onDeleteComment={app.deleteComment}
        />
      </div>
    </EditorRoot>
  );
}
export default App;
