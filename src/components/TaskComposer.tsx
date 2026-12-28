import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type RefObject,
} from 'react';
import type { SectionItem } from '../crdt/listDoc';
import { parsePastedTasks, type ParsedTaskInput } from '../crdt/parseTaskList';

export const SECTION_DROPDOWN_THRESHOLD = 4;

export interface TaskComposerProps {
  sections?: SectionItem[];
  activeSectionId?: string | null;
  onSelectSection?: (sectionId: string | null) => void;
  onAddSection?: (title: string) => SectionItem | null;
  onAddTask: (title: string) => void;
  onAddTasks?: (tasks: ParsedTaskInput[]) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}

export function TaskComposer({
  sections = [],
  activeSectionId = null,
  onSelectSection,
  onAddSection,
  onAddTask,
  onAddTasks,
  inputRef,
}: TaskComposerProps) {
  const [value, setValue] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [creatingSection, setCreatingSection] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [scrollState, setScrollState] = useState({
    hasOverflow: false,
    canScrollLeft: false,
    canScrollRight: false,
  });
  const sectionsRef = useRef<HTMLDivElement | null>(null);
  const scrollToEndRef = useRef(false);

  const useDropdown = sections.length > SECTION_DROPDOWN_THRESHOLD;

  const updateScrollState = useCallback(() => {
    const el = sectionsRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const hasOverflow = maxScroll > 1;
    const canScrollLeft = hasOverflow && el.scrollLeft > 1;
    const canScrollRight = hasOverflow && el.scrollLeft < maxScroll - 1;
    setScrollState((prev) =>
      prev.hasOverflow === hasOverflow &&
      prev.canScrollLeft === canScrollLeft &&
      prev.canScrollRight === canScrollRight
        ? prev
        : { hasOverflow, canScrollLeft, canScrollRight },
    );
  }, []);

  useEffect(() => {
    const el = sectionsRef.current;
    if (!el) return;

    if (scrollToEndRef.current) {
      scrollToEndRef.current = false;
      el.scrollLeft = el.scrollWidth;
    }

    updateScrollState();
    el.addEventListener('scroll', updateScrollState, { passive: true });
    window.addEventListener('resize', updateScrollState);

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateScrollState)
        : null;
    observer?.observe(el);

    return () => {
      el.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
      observer?.disconnect();
    };
  }, [sections, creatingSection, useDropdown, updateScrollState]);

  const activeSection = activeSectionId
    ? sections.find((s) => s.id === activeSectionId) ?? null
    : null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    onAddTask(trimmed);
    setValue('');
    setAnnouncement('');
  };

  const handleCreateSection = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newSectionTitle.trim();
    if (!trimmed || !onAddSection) return;
    const created = onAddSection(trimmed);
    setNewSectionTitle('');
    setCreatingSection(false);
    if (created) {
      onSelectSection?.(created.id);
      scrollToEndRef.current = true;
    }
    inputRef?.current?.focus();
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
    <div className="composer-wrap">
      {sections.length > 0 && (
        creatingSection ? (
          <form className="section-create-form" onSubmit={handleCreateSection}>
            <label htmlFor="composer-new-section" className="sr-only">
              Section name
            </label>
            <input
              id="composer-new-section"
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
              className="section-action-btn"
              aria-label="Cancel new section"
              onClick={() => {
                setCreatingSection(false);
                setNewSectionTitle('');
              }}
            >
              ×
            </button>
          </form>
        ) : (
          <div
            className={`composer-sections-bar${useDropdown ? ' composer-sections-bar--select' : ''}`}
          >
            {useDropdown ? (
              <div className="composer-section-select-wrap">
                <label htmlFor="composer-target-section" className="sr-only">
                  Target section
                </label>
                <select
                  id="composer-target-section"
                  className="section-select"
                  value={activeSectionId ?? ''}
                  data-active={activeSectionId ? 'true' : undefined}
                  onChange={(e) => onSelectSection?.(e.target.value || null)}
                >
                  <option value="">No section</option>
                  {sections.map((section) => (
                    <option key={section.id} value={section.id}>
                      {section.title}
                    </option>
                  ))}
                </select>
                <svg
                  className="section-select-chevron"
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
              </div>
            ) : (
              <div
                ref={sectionsRef}
                className="composer-sections"
                role="group"
                aria-label="Target section"
                data-scroll-left={scrollState.canScrollLeft ? 'true' : undefined}
                data-scroll-right={scrollState.canScrollRight ? 'true' : undefined}
              >
                {sections.map((section) => {
                  const isSelected = activeSectionId === section.id;
                  return (
                    <button
                      key={section.id}
                      type="button"
                      className={`section-pill${isSelected ? ' section-pill--active' : ''}`}
                      aria-pressed={isSelected}
                      onClick={() => onSelectSection?.(isSelected ? null : section.id)}
                    >
                      {section.title}
                    </button>
                  );
                })}
              </div>
            )}
            {onAddSection && (
              <div
                className="composer-sections-action"
                data-overflow={!useDropdown && scrollState.hasOverflow ? 'true' : undefined}
              >
                <button
                  type="button"
                  className="section-pill section-pill--add"
                  onClick={() => setCreatingSection(true)}
                >
                  + Section
                </button>
              </div>
            )}
          </div>
        )
      )}

      <form className="composer" onSubmit={handleSubmit}>
        <label htmlFor="new-task-input" className="sr-only">
          Add an item
        </label>
        <input
          ref={inputRef}
          id="new-task-input"
          type="text"
          className="composer-input"
          placeholder={activeSection ? `Add to ${activeSection.title}…` : 'Add an item…'}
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
    </div>
  );
}
