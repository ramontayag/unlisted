import { useState, type ClipboardEvent, type FormEvent } from 'react';
import { parsePastedTasks, type ParsedTaskInput } from '../crdt/parseTaskList';

export interface TaskComposerProps {
  onAddTask: (title: string) => void;
  onAddTasks?: (tasks: ParsedTaskInput[]) => void;
}

export function TaskComposer({ onAddTask, onAddTasks }: TaskComposerProps) {
  const [value, setValue] = useState('');
  const [announcement, setAnnouncement] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    onAddTask(trimmed);
    setValue('');
    setAnnouncement('');
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!text) return;

    const parsed = parsePastedTasks(text);
    if (parsed.isBulk) {
      e.preventDefault();
      if (onAddTasks) {
        onAddTasks(parsed.items);
      } else {
        for (const item of parsed.items) {
          onAddTask(item.title);
        }
      }
      setAnnouncement(`Added ${parsed.items.length} items`);
      return;
    }

    if (value.trim().length === 0 && parsed.items.length === 1 && parsed.hadBullet) {
      e.preventDefault();
      setValue(parsed.items[0].title);
      setAnnouncement('');
    }
  };

  return (
    <form className="composer" onSubmit={handleSubmit}>
      <label htmlFor="new-task-input" className="sr-only">
        Add an item
      </label>
      <input
        id="new-task-input"
        type="text"
        className="composer-input"
        placeholder="Add an item…"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          if (announcement) setAnnouncement('');
        }}
        onPaste={handlePaste}
        autoComplete="off"
        autoCapitalize="sentences"
        enterKeyHint="done"
      />
      <button
        type="submit"
        className="composer-submit"
        disabled={value.trim().length === 0}
        aria-label="Add item"
      >
        +
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </form>
  );
}
