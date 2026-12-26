import { useEffect, type ReactNode } from 'react';
import {
  GraphicalInstalledEditor,
  isGraphicalInteraction,
  readGraphicalProject,
} from '@graphical/editor/native';
import '@graphical/editor/styles.css';
import { registerEditorInteraction } from './interaction-boundary';
import project from './project.json';
import theme from './themes/graphical.json';
import roleMap from './role-map.json';

const current = readGraphicalProject(
  project,
  { 'themes/graphical.json': theme },
  roleMap,
);

export interface InstalledEditorProps {
  children: ReactNode;
  route: string;
  navigationRoute?: string;
}

export default function InstalledEditor({
  children,
  route,
  navigationRoute,
}: InstalledEditorProps) {
  useEffect(() => registerEditorInteraction(isGraphicalInteraction), []);

  return (
    <GraphicalInstalledEditor
      document={current.document}
      roleMap={current.roleMap}
      handoffContext={current.handoffContext}
      route={route}
      navigationRoute={navigationRoute}
      initialPanelOpen
      adoptSkillPath=".agents/skills/graphical-adopt/SKILL.md"
    >
      {children}
    </GraphicalInstalledEditor>
  );
}
