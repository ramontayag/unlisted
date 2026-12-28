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
  showSectionPicker?: boolean;
  onSelectSection?: (sectionId: string | null) => void;
  onAddTask: (title: string) => void;
  onAddTasks?: (tasks: ParsedTaskInput[]) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}

export function TaskComposer({
  sections = [],
  activeSectionId = null,
  showSectionPicker = true,
  onSelectSection,
  onAddTask,
  onAddTasks,
  inputRef,
}: TaskComposerProps) {
  const [value, setValue] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [scrollState, setScrollState] = useState({
    canScrollLeft: false,
    canScrollRight: false,
  });
  const sectionsRef = useRef<HTMLDivElement | null>(null);

  const useDropdown = sections.length > SECTION_DROPDOWN_THRESHOLD;

  const updateScrollState = useCallback(() => {
    const el = sectionsRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const hasOverflow = maxScroll > 1;
    const canScrollLeft = hasOverflow && el.scrollLeft > 1;
    const canScrollRight = hasOverflow && el.scrollLeft < maxScroll - 1;
    setScrollState((prev) =>
      prev.canScrollLeft === canScrollLeft &&
      prev.canScrollRight === canScrollRight
        ? prev
        : { canScrollLeft, canScrollRight },
    );
  }, []);

  useEffect(() => {
    const el = sectionsRef.current;
    if (!el) return;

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
  }, [sections, useDropdown, showSectionPicker, updateScrollState]);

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
      {showSectionPicker && sections.length > 0 && (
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
        </div>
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
