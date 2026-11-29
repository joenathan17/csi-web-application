import { git } from './project-maintenance.mjs';

if (!git(['rev-parse', '--is-inside-work-tree'], undefined, true)) {
  git(['init', '-b', 'main']);
  console.log('Initialized the CSI Git repository on main.');
}
git(['config', '--local', 'core.hooksPath', '.githooks']);
console.log('Enabled the CSI staged-project consistency hook.');
