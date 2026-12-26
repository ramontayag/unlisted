import { useState, type FormEvent } from 'react';

export interface TaskComposerProps {
  onAddTask: (title: string) => void;
}

export function TaskComposer({ onAddTask }: TaskComposerProps) {
  const [value, setValue] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    onAddTask(trimmed);
    setValue('');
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
        onChange={(e) => setValue(e.target.value)}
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
    </form>
  );
}
