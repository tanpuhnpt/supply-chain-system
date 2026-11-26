/* Nút "Sinh dòng vật tư": lưu bản hiện tại → máy chủ kiểm tra → người dùng xác nhận → tạo dòng và khóa BOM. */
import { errorText } from '../../../api';
import type { Issue } from './remote';
import type { Bom } from '../useBomController';

function issueText(bom: Bom, issue: Issue): string {
  const t = bom.t;
  switch (issue.code) {
    case 'no_markers': return t('bom.issueNoMarkers');
    case 'invalid_state': return t('bom.issueInvalidState');
    case 'marker_off_drawing': return t('bom.issueOffDrawing', { n: issue.marker });
    case 'code_taken': return t('bom.issueCodeTaken', { code: issue.value });
    case 'category_names': {
      const { vi, zh } = issue.names;
      const missing = [!vi.trim() && t('bom.langVi'), !zh.trim() && t('bom.langZh')].filter(Boolean).join(', ');
      const name = vi.trim() || zh.trim() || t('bom.unnamedCategory');
      return t('bom.issueCategoryName', { n: issue.category, name, langs: missing });
    }
  }
}

const showIssues = (bom: Bom, issues: Issue[]) => bom.confirm({
  title: bom.t('bom.generateFailTitle'),
  message: [bom.t('bom.generateFailIntro'), ...issues.map((i) => '• ' + issueText(bom, i))].join('\n'),
  okText: bom.t('bom.close'), danger: false, hideCancel: true,
});

export async function generateLines(bom: Bom) {
  const remote = bom.remote;
  if (!remote || bom.lock) return;
  if (!bom.state.items.length) { bom.toast(bom.t('bom.toastNoMarkers')); return; }

  bom.setLock('busy'); // không cho sửa trong lúc máy chủ đang xử lý bản đã lưu
  try {
    if (!(await remote.saveNow())) return; // lỗi lưu đã được báo
    const check = await remote.generateLines(true);
    if (!check) return;
    if ('issues' in check) { await showIssues(bom, check.issues); return; }

    const ok = await bom.confirm({
      message: bom.t('bom.confirmGenerate', { n: check.count }), okText: bom.t('bom.generate'),
    });
    if (!ok) return;

    const done = await remote.generateLines(false);
    if (!done) return;
    if ('issues' in done) { await showIssues(bom, done.issues); return; }
    bom.toast(bom.t('bom.toastGenerated', { n: done.count }));
  } catch (e) {
    bom.toast(bom.t('bom.generateError', { msg: errorText(e) }));
  } finally {
    bom.setLock(remote.linesGenerated ? 'generated' : null);
  }
}
