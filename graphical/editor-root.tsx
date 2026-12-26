import { useEffect, useState, type ComponentType, type ReactNode } from 'react';

type HostProps = {
  children: ReactNode;
  route: string;
  navigationRoute?: string;
};

const loadDevelopmentEditor = import.meta.env.DEV
  ? () => import('./development-editor')
  : null;

export default function EditorRoot(props: HostProps) {
  const [Editor, setEditor] = useState<ComponentType<HostProps> | null>(null);

  useEffect(() => {
    if (!loadDevelopmentEditor) return;
    let active = true;
    void loadDevelopmentEditor().then(
      ({ default: editor }) => {
        if (active) setEditor(() => editor);
      },
      (error) => {
        if (active) {
          console.error('Graphical shell unavailable; app retained.', error);
        }
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return Editor ? <Editor {...props} /> : props.children;
}
