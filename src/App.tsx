import { useCallback, useEffect, useRef, useState } from 'react';
import EditorRoot from '../graphical/editor-root';
import { isEditorInteraction } from '../graphical/interaction-boundary';
import { Header } from './components/Header';
import { ListsDrawer } from './components/ListsDrawer';
import { ShareDrawer } from './components/ShareDrawer';
import { SyncDrawer } from './components/SyncDrawer';
import { TaskCommentsDrawer } from './components/TaskCommentsDrawer';
import { TaskComposer } from './components/TaskComposer';
import { TaskList } from './components/TaskList';
import { parsePastedTasks, type ParsedTaskInput } from './crdt/parseTaskList';
import { useUnlistedApp } from './state/useUnlistedApp';
import { useVisualViewport } from './state/useVisualViewport';

type OpenDrawer = 'none' | 'lists' | 'share' | 'sync';

function routeForState(drawer: OpenDrawer, hasCommentsOpen: boolean): string {
  if (hasCommentsOpen) return '/comments';
  if (drawer === 'lists') return '/lists';
  if (drawer === 'share') return '/share';
  if (drawer === 'sync') return '/sync';
  return '/';
}

export function App() {
  const app = useUnlistedApp();
  const viewport = useVisualViewport();
  const mainRef = useRef<HTMLElement | null>(null);
  const [openDrawer, setOpenDrawer] = useState<OpenDrawer>('none');
  const [activeCommentTaskId, setActiveCommentTaskId] = useState<string | null>(null);

  const completedCount = app.tasks.filter((t) => t.completed).length;
  const activeCommentTask =
    activeCommentTaskId !== null
      ? (app.tasks.find((t) => t.id === activeCommentTaskId) ?? null)
      : null;
  const activeTaskComments = activeCommentTask
    ? app.comments.filter((c) => c.taskId === activeCommentTask.id)
    : [];
  const hasOverlayOpen = openDrawer !== 'none' || activeCommentTask !== null;

  const handleAddTasks = useCallback(
    (items: ParsedTaskInput[]) => {
      app.addTasks(items);
      mainRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' });
    },
    [app.addTasks],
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

  return (
    <EditorRoot route={routeForState(openDrawer, activeCommentTask !== null)}>
      <div
        className="app-shell"
        data-keyboard-open={viewport.keyboardOpen ? 'true' : undefined}
        data-vv-offset={viewport.hasOffset ? 'true' : undefined}
      >
        <Header
          title={app.title}
          listCount={app.lists.length}
          completedCount={completedCount}
          totalCount={app.tasks.length}
          isOnline={app.isOnline}
          peerCount={app.peerCount}
          relayStatuses={app.relayStatuses}
          onTitleChange={app.setTitle}
          onOpenLists={() => setOpenDrawer('lists')}
          onOpenSync={() => setOpenDrawer('sync')}
          onOpenShare={() => setOpenDrawer('share')}
        />

        <main className="app-main" ref={mainRef}>
          <div className="app-main-inner">
            <TaskList
              tasks={app.tasks}
              comments={app.comments}
              onToggle={app.toggleTask}
              onRename={app.renameTask}
              onDelete={app.deleteTask}
              onOpenComments={(id) => {
                setOpenDrawer('none');
                setActiveCommentTaskId(id);
              }}
              onClearCompleted={app.clearCompleted}
            />
          </div>
        </main>

        <div className="composer-dock">
          <TaskComposer
            onAddTask={(title) => {
              app.addTask(title);
              mainRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' });
            }}
            onAddTasks={handleAddTasks}
          />
        </div>

        <ListsDrawer
          open={openDrawer === 'lists'}
          lists={app.lists}
          activeListId={app.activeListId}
          relayCount={app.relayUrls.length}
          onClose={() => setOpenDrawer('none')}
          onCreateNew={app.createNewList}
          onSelectList={app.switchToList}
          onOpenSecret={app.openSecretInput}
          onForgetList={app.forgetList}
          onOpenSync={() => setOpenDrawer('sync')}
        />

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
