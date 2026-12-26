type Interaction = {
  target: EventTarget | null;
  composedPath?: () => EventTarget[];
};

type Boundary = (event: Interaction) => boolean;

let boundary: Boundary | undefined;

export function isEditorInteraction(event: Interaction): boolean {
  return boundary?.(event) ?? false;
}

export function registerEditorInteraction(next: Boundary): () => void {
  boundary = next;
  return () => {
    if (boundary === next) {
      boundary = undefined;
    }
  };
}
