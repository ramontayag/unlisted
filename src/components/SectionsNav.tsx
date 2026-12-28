import { useState, type FormEvent } from 'react';
import type { SectionItem, TaskItem } from '../crdt/listDoc';
import { Drawer } from './Drawer';

export const UNGROUPED_SECTION_FILTER = '__none__';

export type SectionFilter = 'all' | typeof UNGROUPED_SECTION_FILTER | string;

export interface SectionsNavProps {
  sections: SectionItem[];
  tasks: TaskItem[];
  selectedView: SectionFilter;
  idPrefix: string;
  onSelectView: (view: SectionFilter) => void;
  onAddSection: (title: string) => SectionItem | null;
}

export function SectionsNav({
  sections,
  tasks,
  selectedView,
  idPrefix,
  onSelectView,
  onAddSection,
}: SectionsNavProps) {
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');

  const activeTasks = tasks.filter((t) => !t.completed);
  const ungroupedTotal = tasks.filter((t) => !t.sectionId).length;
  const ungroupedActive = activeTasks.filter((t) => !t.sectionId).length;
  const activeCounts = new Map<string, number>();
  for (const section of sections) {
    activeCounts.set(section.id, 0);
  }
  for (const task of activeTasks) {
    if (task.sectionId && activeCounts.has(task.sectionId)) {
      activeCounts.set(task.sectionId, (activeCounts.get(task.sectionId) ?? 0) + 1);
    }
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    const created = onAddSection(trimmed);
    setNewTitle('');
    setCreating(false);
    if (created) {
      onSelectView(created.id);
    }
  };

  const inputId = `${idPrefix}-new-section-input`;

  return (
    <nav className="sections-nav" aria-label="Sections">
      <div className="sections-nav-heading">
        <span className="section-label">Sections</span>
      </div>

      <ul className="sections-nav-list">
        <li>
          <button
            type="button"
            className="sections-nav-btn"
            aria-current={selectedView === 'all' ? 'true' : undefined}
            onClick={() => onSelectView('all')}
          >
            <span
              className={`led ${selectedView === 'all' ? 'led--orange' : 'led--slate'}`}
              aria-hidden="true"
            />
            <span className="sections-nav-name">All</span>
            <span className="sections-nav-count">{activeTasks.length}</span>
          </button>
        </li>

        {ungroupedTotal > 0 && (
          <li>
            <button
              type="button"
              className="sections-nav-btn"
              aria-current={selectedView === UNGROUPED_SECTION_FILTER ? 'true' : undefined}
              onClick={() => onSelectView(UNGROUPED_SECTION_FILTER)}
            >
              <span
                className={`led ${selectedView === UNGROUPED_SECTION_FILTER ? 'led--orange' : 'led--slate'}`}
                aria-hidden="true"
              />
              <span className="sections-nav-name">No section</span>
              <span className="sections-nav-count">{ungroupedActive}</span>
            </button>
          </li>
        )}

        {sections.map((section) => {
          const isActive = selectedView === section.id;
          const count = activeCounts.get(section.id) ?? 0;
          return (
            <li key={section.id}>
              <button
                type="button"
                className="sections-nav-btn"
                aria-current={isActive ? 'true' : undefined}
                onClick={() => onSelectView(section.id)}
              >
                <span
                  className={`led ${isActive ? 'led--orange' : 'led--slate'}`}
                  aria-hidden="true"
                />
                <span className="sections-nav-name">{section.title}</span>
                <span className="sections-nav-count">{count}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="sections-nav-footer">
        {creating ? (
          <form className="sections-nav-create-form" onSubmit={handleSubmit}>
            <label htmlFor={inputId} className="sr-only">
              Section name
            </label>
            <input
              id={inputId}
              type="text"
              className="field-input"
              placeholder="Section name…"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setCreating(false);
                  setNewTitle('');
                }
              }}
              autoFocus
              maxLength={40}
              enterKeyHint="done"
            />
            <div className="sections-nav-create-actions">
              <button
                type="submit"
                className="btn-secondary btn-inline"
                disabled={newTitle.trim().length === 0}
              >
                Add
              </button>
              <button
                type="button"
                className="text-action"
                onClick={() => {
                  setCreating(false);
                  setNewTitle('');
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="text-action text-action--flush"
            onClick={() => setCreating(true)}
          >
            + Add section
          </button>
        )}
      </div>
    </nav>
  );
}

export interface SectionsDrawerProps {
  open: boolean;
  sections: SectionItem[];
  tasks: TaskItem[];
  selectedView: SectionFilter;
  onClose: () => void;
  onSelectView: (view: SectionFilter) => void;
  onAddSection: (title: string) => SectionItem | null;
}

export function SectionsDrawer({
  open,
  sections,
  tasks,
  selectedView,
  onClose,
  onSelectView,
  onAddSection,
}: SectionsDrawerProps) {
  return (
    <Drawer open={open} title="Sections" side="left" onClose={onClose}>
      <SectionsNav
        sections={sections}
        tasks={tasks}
        selectedView={selectedView}
        idPrefix="drawer"
        onSelectView={(view) => {
          onSelectView(view);
          onClose();
        }}
        onAddSection={onAddSection}
      />
    </Drawer>
  );
}
