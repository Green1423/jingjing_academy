import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { syncNotebookTitleInList } from '../src/utils/overviewMerge.ts';

test('syncNotebookTitleInList updates the matching notebook immutably and keeps identity when unchanged', () => {
  const list = [
    { id: 'nb-1', title: '我是GPT语初学者' },
    { id: 'nb-2', title: '线性代数' },
  ];

  assert.equal(syncNotebookTitleInList(undefined, 'nb-1', '新标题'), undefined);
  assert.equal(syncNotebookTitleInList(list, 'nb-1', '   '), list);
  assert.equal(syncNotebookTitleInList(list, 'nb-1', '我是GPT语初学者'), list);
  assert.equal(syncNotebookTitleInList(list, 'nb-missing', '新标题'), list);

  const updated = syncNotebookTitleInList(list, 'nb-1', '  GPT 语入门：《现代教程》  ');
  assert.ok(updated);
  assert.notEqual(updated, list);
  assert.deepEqual(updated, [
    { id: 'nb-1', title: 'GPT 语入门：《现代教程》' },
    { id: 'nb-2', title: '线性代数' },
  ]);
  assert.equal(updated[1], list[1]);
});

test('sidebar, Hub header, context menu, and store keep notebook titles synchronized and support right-click rename', () => {
  const read = (rel: string) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

  const sidebar = read('src/components/Sidebar.tsx');
  assert.match(sidebar, /docTitle:\s*s\.doc\.title/);
  assert.match(sidebar, /nb\.id === docId && docTitle\.trim\(\) \? docTitle : nb\.title/);

  const hubHeader = read('src/components/hub/HubHeader.tsx');
  assert.match(hubHeader, /data-ctx-notebook-id=\{notebookId\}/);

  const resolve = read('src/components/contextmenu/resolveContextTarget.ts');
  assert.match(resolve, /notebookId === doc\.id && doc\.title\.trim\(\) \? doc\.title/);

  const menuItems = read('src/components/contextmenu/items/LibraryMenuItems.tsx');
  assert.match(menuItems, /重命名笔记本/);
  assert.match(menuItems, /startRenamingNotebook\(target\)/);

  const appMenu = read('src/components/AppContextMenu.tsx');
  assert.match(appMenu, /heading="重命名笔记本"/);
  assert.match(appMenu, /renameNotebook\(id, title\)/);

  const notebookActions = read('src/store/actions/notebookActions.ts');
  assert.match(notebookActions, /renameNotebook:\s*async\s*\(notebookId, newTitle\)/);
  assert.match(notebookActions, /syncNotebookTitleInList\(s\.notebooks, loaded\.id, loaded\.title\)/);

  const appActions = read('src/store/actions/appActions.ts');
  assert.match(appActions, /syncNotebookTitleInList\(nbs, loaded\.id, loaded\.title\)/);

  const conciergeActions = read('src/store/actions/conciergeActions.ts');
  assert.match(conciergeActions, /if \(s\.doc\.id !== originNotebookId\) \{\s*const synced = syncNotebookTitleInList/);

  const sendPrompt = read('src/store/actions/sendPromptAction.ts');
  assert.match(sendPrompt, /if \(s\.doc\.id !== originNotebookId\) \{\s*const synced = syncNotebookTitleInList/);
});
