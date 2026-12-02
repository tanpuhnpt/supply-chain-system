/* Nút "Sinh dòng vật tư" / "Cập nhật dòng vật tư": lưu bản hiện tại → máy chủ kiểm tra và đếm → người dùng xác nhận → ghi.
   BOM không bị khóa sau đó: sửa tiếp rồi bấm lại để cập nhật (xem backend/src/routes/bom.ts). */
import { errorText } from '../../../api';
import type { Issue, SyncSummary } from './remote';
import type { Bom } from '../useBomController';

function issueText(bom: Bom, issue: Issue): string {
  const t = bom.t;
  switch (issue.code) {
    case 'no_markers':
      return t('bom.issueNoMarkers');
    case 'invalid_state':
      return t('bom.issueInvalidState');
    case 'marker_off_drawing':
      return t('bom.issueOffDrawing', { n: issue.marker });
    case 'code_taken':
      return t('bom.issueCodeTaken', { code: issue.value });
    case 'line_in_use':
      return t('bom.issueLineInUse', { code: issue.value });
    case 'category_names': {
      const { vi, zh } = issue.names;
      const missing = [!vi.trim() && t('bom.langVi'), !zh.trim() && t('bom.langZh')].filter(Boolean).join(', ');
      const name = vi.trim() || zh.trim() || t('bom.unnamedCategory');
      return t('bom.issueCategoryName', { n: issue.category, name, langs: missing });
    }
  }
}

const showIssues = (bom: Bom, issues: Issue[]) =>
  bom.confirm({
    title: bom.t('bom.generateFailTitle'),
    message: [bom.t('bom.generateFailIntro'), ...issues.map((i) => '• ' + issueText(bom, i))].join('\n'),
    okText: bom.t('bom.close'),
    danger: false,
    hideCancel: true,
  });

/** Tóm tắt những gì sẽ đổi, để người dùng xác nhận. */
function summaryText(bom: Bom, s: SyncSummary): string {
  const t = bom.t;
  const rows = [
    s.created && t('bom.syncCreated', { n: s.created }),
    s.updated && t('bom.syncUpdated', { n: s.updated, r: s.renamed }),
    s.removed.length && t('bom.syncRemoved', { n: s.removed.length, codes: s.removed.join(', ') }),
  ].filter(Boolean);
  return [t('bom.confirmSync'), ...rows.map((r) => '• ' + r)].join('\n');
}

export async function generateLines(bom: Bom) {
  const remote = bom.remote;
  if (!remote || bom.lock) return;
  const first = !remote.generatedAt;
  if (first && !bom.state.items.length) {
    bom.toast(bom.t('bom.toastNoMarkers'));
    return;
  }

  bom.setLock('busy'); // không cho sửa trong lúc máy chủ đang xử lý bản đã lưu
  try {
    if (!(await remote.saveNow())) return; // lỗi lưu đã được báo
    const check = await remote.generateLines(true);
    if ('issues' in check) {
      await showIssues(bom, check.issues);
      return;
    }
    if (!check.created && !check.updated && !check.removed.length) {
      bom.toast(bom.t('bom.toastInSync'));
      return;
    }

    const ok = await bom.confirm({
      message: summaryText(bom, check),
      okText: first ? bom.t('bom.generate') : bom.t('bom.sync'),
      danger: check.removed.length > 0,
    });
    if (!ok) return;

    const done = await remote.generateLines(false);
    if ('issues' in done) {
      await showIssues(bom, done.issues);
      return;
    }
    bom.toast(bom.t('bom.toastSynced'));
  } catch (e) {
    bom.toast(bom.t('bom.generateError', { msg: errorText(e) }));
  } finally {
    bom.setLock(null);
  }
}
