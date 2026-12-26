import { useState } from 'react';
import EditorRoot from '../graphical/editor-root';
import { Header } from './components/Header';
import { ListsDrawer } from './components/ListsDrawer';
import { ShareDrawer } from './components/ShareDrawer';
import { SyncDrawer } from './components/SyncDrawer';
import { TaskComposer } from './components/TaskComposer';
import { TaskList } from './components/TaskList';
import { useUnlistedApp } from './state/useUnlistedApp';

type OpenDrawer = 'none' | 'lists' | 'share' | 'sync';

function routeForDrawer(drawer: OpenDrawer): string {
  if (drawer === 'lists') return '/lists';
  if (drawer === 'share') return '/share';
  if (drawer === 'sync') return '/sync';
  return '/';
}

export function App() {
  const app = useUnlistedApp();
  const [openDrawer, setOpenDrawer] = useState<OpenDrawer>('none');

  const completedCount = app.tasks.filter((t) => t.completed).length;

  return (
    <EditorRoot route={routeForDrawer(openDrawer)}>
      <div className="app-shell">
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

        <main className="app-main">
          <TaskList
            tasks={app.tasks}
            onToggle={app.toggleTask}
            onRename={app.renameTask}
            onDelete={app.deleteTask}
            onClearCompleted={app.clearCompleted}
          />
        </main>

        <div className="composer-dock">
          <TaskComposer onAddTask={app.addTask} />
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
          onClose={() => setOpenDrawer('none')}
          onAddRelay={app.addRelayUrl}
          onUpdateRelay={app.updateRelayUrl}
          onRemoveRelay={app.removeRelayUrl}
        />
      </div>
    </EditorRoot>
  );
}
export default App;
