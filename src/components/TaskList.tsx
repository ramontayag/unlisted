import { useState, type FormEvent } from 'react';
import type { CommentItem, SectionItem, TaskItem } from '../crdt/listDoc';
import { TaskRow } from './TaskRow';

export interface TaskListProps {
  sections: SectionItem[];
  tasks: TaskItem[];
  comments: CommentItem[];
  collapsedSectionIds: ReadonlySet<string>;
  onToggleSectionCollapse: (sectionId: string) => void;
  onToggle: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onSetTaskSection: (taskId: string, sectionId: string | null) => void;
  onDelete: (id: string) => void;
  onOpenComments: (id: string) => void;
  onClearCompleted: () => void;
  onAddSection: (title: string) => void;
  onRenameSection: (id: string, title: string) => void;
  onMoveSection: (id: string, direction: 'up' | 'down') => void;
  onDeleteSection: (id: string) => void;
  onSelectSectionForComposer: (sectionId: string) => void;
}

export function TaskList({
  sections,
  tasks,
  comments,
  collapsedSectionIds,
  onToggleSectionCollapse,
  onToggle,
  onRename,
  onSetTaskSection,
  onDelete,
  onOpenComments,
  onClearCompleted,
  onAddSection,
  onRenameSection,
  onMoveSection,
  onDeleteSection,
  onSelectSectionForComposer,
}: TaskListProps) {
  const [creatingSection, setCreatingSection] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [managingSectionId, setManagingSectionId] = useState<string | null>(null);
  const [renamingSectionId, setRenamingSectionId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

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

  const active = tasks.filter((t) => !t.completed);
  const completed = tasks.filter((t) => t.completed);
  const ungroupedActive = active.filter((t) => !t.sectionId);
  const activeBySection = new Map<string, TaskItem[]>();
  for (const section of sections) {
    activeBySection.set(section.id, []);
  }
  for (const task of active) {
    if (task.sectionId && activeBySection.has(task.sectionId)) {
      activeBySection.get(task.sectionId)!.push(task);
    }
  }

  const renderTaskRow = (task: TaskItem) => (
    <TaskRow
      key={task.id}
      task={task}
      commentCount={commentCounts.get(task.id) ?? 0}
      sections={sections}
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
      <>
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
      </>
    );
  }

  return (
    <>
      {ungroupedActive.length > 0 && (
        <section className="task-section" aria-label="Active items">
          <ul className="task-list">{ungroupedActive.map(renderTaskRow)}</ul>
        </section>
      )}

      {sections.map((section, index) => {
        const sectionTasks = activeBySection.get(section.id) ?? [];
        const isCollapsed = collapsedSectionIds.has(section.id);
        const isRenaming = renamingSectionId === section.id;
        const isManaging = managingSectionId === section.id;

        return (
          <section key={section.id} className="task-section" aria-label={section.title}>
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

                  <div className="section-actions">
                    <button
                      type="button"
                      className="section-action-btn"
                      onClick={() => onSelectSectionForComposer(section.id)}
                      aria-label={`Add item to ${section.title}`}
                      title={`Add to ${section.title}`}
                    >
                      +
                    </button>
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
                <ul className="task-list">{sectionTasks.map(renderTaskRow)}</ul>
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
            <button type="button" className="text-action" onClick={onClearCompleted}>
              Clear completed
            </button>
          </div>
          <ul className="task-list">{completed.map(renderTaskRow)}</ul>
        </section>
      )}
    </>
  );
}
